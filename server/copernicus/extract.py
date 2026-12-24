#!/usr/bin/env python3
"""MARCHECK — extracción de previsiones marinas de Copernicus Marine para una lista de puntos.

Lo ejecuta el servidor (server/data/providers/copernicus.js) como proceso aparte: lee por la entrada estándar
{"points": [{"lat": .., "lon": ..}, ...], "region": "ibi" | "global"} y escribe por la salida estándar
{"ok": true, "results": [{gridLat, gridLon, series: [{t, waveHeight, ...}], hasData, searchedSea}, ...]}
o {"ok": false, "kind": "auth" | "server" | "timeout" | "client" | "memory", "message": "..."}.

MEMORIA ACOTADA (causa del reinicio en Render en la v2.1):
  La herramienta de Copernicus, por defecto, agrupa hasta 100 trozos del almacén Zarr en cada bloque de lectura;
  con toda la costa española eso eran cientos de MB por bloque y el contenedor de 512 MB se quedaba sin memoria.
  Ahora se abre SIN agrupar (chunk_size_limit=0: lectura perezosa trozo a trozo) y se lee de dos formas:
  · Muchos puntos (malla costera): servicio «por mapas» (timeChunked: un trozo = un instante de todo el dominio).
    Se lee instante a instante y variable a variable, y de cada mapa se toman solo los puntos pedidos.
  · Pocos puntos (zona nueva de un usuario): servicio «por series» (geoChunked: un trozo = 16×16 celdas con toda
    la serie temporal). Se lee una ventana pequeña alrededor de cada punto.
  En ningún momento hay en memoria más de unos pocos mapas a la vez.

Fuente: Copernicus Marine Service (gratuito con registro; uso comercial permitido citando la fuente).
  · IBI (26–56° N, 19° O–5° E: toda España). Oleaje horario 1/36°: VHM0, VMDR, VTPK, VHM0_SW1, VMDR_SW1, VTM01_SW1.
    Física (medias horarias de superficie, con marea): thetao, uo, vo, zos.
  · GLOBAL (alternativa): oleaje cada 3 h a 1/12° y física horaria; su nivel del mar no incluye la marea astronómica,
    así que no se usa para mareas («sin datos»).
Para cada punto se toma la celda de MAR más cercana (≤ 12 km). Nunca se rellenan huecos: lo que falta sale null.
"""
import json, math, os, sys, time, traceback

DATASETS = {
    'ibi': [
        {'id': os.environ.get('CMEMS_IBI_WAV', 'cmems_mod_ibi_wav_anfc_0.027deg_PT1H-i'), 'kind': 'wav', 'tide': False},
        {'id': os.environ.get('CMEMS_IBI_PHY', 'cmems_mod_ibi_phy_anfc_0.027deg-2D_PT1H-m'), 'kind': 'phy', 'tide': True},
    ],
    'global': [
        {'id': os.environ.get('CMEMS_GLO_WAV', 'cmems_mod_glo_wav_anfc_0.083deg_PT3H-i'), 'kind': 'wav', 'tide': False},
        {'id': os.environ.get('CMEMS_GLO_PHY', 'cmems_mod_glo_phy_anfc_0.083deg_PT1H-m'), 'kind': 'phy', 'tide': False},
    ],
}
WAV = {'VHM0': 'waveHeight', 'VMDR': 'waveDir', 'VTPK': 'wavePeriod', 'VHM0_SW1': 'swellHeight', 'VMDR_SW1': 'swellDir', 'VTM01_SW1': 'swellPeriod'}
PHY = ['thetao', 'uo', 'vo', 'zos']
SEARCH_KM = 12.0
GEO_MAX_POINTS = int(os.environ.get('COPERNICUS_GEO_MAX', '12'))  # hasta aquí, lectura por series; más, por mapas
THREADS = max(1, int(os.environ.get('COPERNICUS_THREADS', '2')))
FAKE = os.environ.get('COPERNICUS_FAKE') == '1'  # solo pruebas automáticas: datos sintéticos, nunca en producción


def km(a, b, c, d):
    r = math.pi / 180
    x = math.sin((c - a) * r / 2) ** 2 + math.cos(a * r) * math.cos(c * r) * math.sin((d - b) * r / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(x))


class Fail(Exception):
    def __init__(self, kind, message):
        super().__init__(message); self.kind = kind


def rss_mb():
    try:
        with open('/proc/self/status') as f:
            for line in f:
                if line.startswith('VmRSS:'): return int(line.split()[1]) / 1024
    except Exception:
        pass
    return 0.0


# ---------- apertura (perezosa, sin agrupar trozos) ----------
def open_real(ds_id, names, bbox, start, end, service):
    import copernicusmarine as cm
    try:
        return cm.open_dataset(
            dataset_id=ds_id, variables=names,
            minimum_longitude=bbox[2], maximum_longitude=bbox[3], minimum_latitude=bbox[0], maximum_latitude=bbox[1],
            start_datetime=start, end_datetime=end, service=service,
            chunk_size_limit=0,  # CLAVE: sin bloques dask agrupados → solo se descargan y decodifican los trozos leídos
            username=os.environ.get('COPERNICUSMARINE_SERVICE_USERNAME'), password=os.environ.get('COPERNICUSMARINE_SERVICE_PASSWORD'))
    except cm.InvalidUsernameOrPassword:
        raise Fail('auth', 'usuario o contraseña de Copernicus Marine no válidos')
    except cm.CouldNotConnectToAuthenticationSystem:
        raise Fail('server', 'no se puede conectar con el sistema de acceso de Copernicus Marine')
    except Exception as e:  # dataset retirado o renombrado, red, servidor…
        msg = f'{type(e).__name__}: {str(e)[:200]}'
        kind = 'client' if ('not found' in msg.lower() or 'DatasetNotFound' in msg or 'VariableDoesNotExist' in msg) else 'server'
        raise Fail(kind, f'{ds_id}: {msg}')


FAKE_DIR = os.environ.get('COPERNICUS_FAKE_DIR', '/tmp/marcheck-cmems-fake')


def open_fake(ds_id, names, bbox, start, end, service):
    """Datos sintéticos escritos en un almacén Zarr local con el MISMO troceado que Copernicus (un instante por trozo
    en «por mapas»; 16×16 celdas con toda la serie en «por series») y leídos de forma perezosa igual que los reales.
    Así las pruebas miden la memoria y el número de lecturas reales del método."""
    import numpy as np, xarray as xr, urllib.request
    mock = os.environ.get('COPERNICUS_FAKE_URL')
    if mock:  # el simulador decide si «Copernicus» funciona, está caído o rechaza la clave
        mode = urllib.request.urlopen(f'{mock}/cmems?ds={ds_id}&service={service}', timeout=5).read().decode()
        if mode == 'auth': raise Fail('auth', 'usuario o contraseña de Copernicus Marine no válidos')
        if mode in ('down', '503', '500', '502'): raise Fail('server', f'{ds_id}: servicio no disponible ({mode})')
        if mode == 'timeout': time.sleep(3600)
    glo = '_glo_' in ds_id
    kind = 'wav' if 'wav' in ds_id else 'phy'
    chunked = 'time' if service == 'arco-geo-series' else 'geo'
    hour0 = int(time.time() // 86400 * 86400) - 2 * 86400  # malla temporal fija por día (como el producto real)
    path = os.path.join(FAKE_DIR, f'{ds_id}-{chunked}-{hour0}.zarr')
    if not os.path.exists(path):
        os.makedirs(FAKE_DIR, exist_ok=True)
        step = 0.083 if glo else 0.05
        lat = np.round(np.arange(26.0, 45.0, step), 4)  # España entera (IBI real: 26–56 N, 19 O–5 E)
        lon = np.round(np.arange(-19.0, 5.0, step), 4)
        hours = 3 if (kind == 'wav' and glo) else 1
        off = 1800 if ds_id.endswith('-m') else 0      # medias horarias marcadas a la media hora
        n = int(24 * 6 / hours)
        times = np.array([np.datetime64(hour0 + i * 3600 * hours + off, 's') for i in range(n)])
        import dask.array as da
        chunks = (1, len(lat), len(lon)) if chunked == 'time' else (n, 16, 16)
        land = ((np.round(lat[:, None] * 20).astype(int) + np.round(lon[None, :] * 20).astype(int)) % 4 == 0)

        def field(fn):  # se genera trozo a trozo (memoria acotada también al crear los datos de prueba)
            def f(block, block_info=None):
                (a0, a1), (y0, y1), (x0, x1) = block_info[0]['array-location']
                T = (np.arange(a0, a1, dtype='f8') * hours)[:, None, None]
                LA, LO = lat[y0:y1][None, :, None], lon[x0:x1][None, None, :]
                sd = np.abs(np.sin(LA * 12.9898 + LO * 78.233))
                v = fn(T, LA, LO, sd) + 0 * T + 0 * LA + 0 * LO
                return np.where(land[y0:y1, x0:x1][None], np.nan, v).astype('f4')
            return da.zeros((n, len(lat), len(lon)), chunks=chunks, dtype='f4').map_blocks(f, dtype='f4')
        if kind == 'wav':
            fields = {'VHM0': field(lambda T, LA, LO, sd: 0.4 + sd * 1.6 + 0.3 * np.sin(T / 6)), 'VMDR': field(lambda T, LA, LO, sd: sd * 360),
                      'VTPK': field(lambda T, LA, LO, sd: 6 + sd * 7), 'VHM0_SW1': field(lambda T, LA, LO, sd: 0.3 + sd),
                      'VMDR_SW1': field(lambda T, LA, LO, sd: sd * 300), 'VTM01_SW1': field(lambda T, LA, LO, sd: 8 + sd * 6)}
        else:
            fields = {'thetao': field(lambda T, LA, LO, sd: 14 + (44 - LA) * 0.6), 'uo': field(lambda T, LA, LO, sd: 0.2 + 0 * sd),
                      'vo': field(lambda T, LA, LO, sd: 0.1 + 0 * sd), 'zos': field(lambda T, LA, LO, sd: 1.2 * np.sin(2 * np.pi * T / 12.42))}
        ds = xr.Dataset({k: (('time', 'latitude', 'longitude'), v) for k, v in fields.items()},
                        coords={'time': times, 'latitude': lat, 'longitude': lon})
        enc = {k: {'chunks': chunks, 'dtype': 'i2', 'scale_factor': 0.001, '_FillValue': -32767} for k in fields}
        tmp = path + f'.tmp{os.getpid()}'
        ds.to_zarr(tmp, encoding=enc, mode='w', consolidated=True)
        try: os.rename(tmp, path)
        except OSError: pass  # otro proceso lo creó a la vez
        del ds, fields
    ds = xr.open_zarr(path, chunks=None, consolidated=True)
    t0 = np.datetime64(start); t1 = np.datetime64(end)
    ds = ds.sel(time=slice(t0, t1), latitude=slice(bbox[0], bbox[1]), longitude=slice(bbox[2], bbox[3]))
    return ds[[n for n in names if n in ds]]


# ---------- extracción ----------
def squeeze(ds):
    for d in ('depth', 'elevation'):
        if d in ds.dims: ds = ds.isel({d: 0})
    return ds


def nearest_sea(mask, lats, lons, la, lo, oy=0, ox=0):
    """Índices (en la ventana) de la celda con datos más cercana (≤ SEARCH_KM) o None."""
    import numpy as np
    if not len(lats) or not len(lons): return None
    iy = int(np.abs(lats - la).argmin()); ix = int(np.abs(lons - lo).argmin())
    dlat = abs(float(lats[1] - lats[0])) if len(lats) > 1 else 0.03
    dlon = abs(float(lons[1] - lons[0])) if len(lons) > 1 else 0.03
    dy = max(1, int(math.ceil((SEARCH_KM / 111.0) / dlat)))
    dx = max(1, int(math.ceil((SEARCH_KM / (111.0 * max(0.2, math.cos(math.radians(la))))) / dlon)))
    best, bd = None, 1e9
    for y in range(max(0, iy - dy), min(len(lats), iy + dy + 1)):
        for x in range(max(0, ix - dx), min(len(lons), ix + dx + 1)):
            if not mask[y - oy, x - ox]: continue
            d = km(la, lo, float(lats[y]), float(lons[x]))
            if d < bd: best, bd = (y, x), d
    return best if bd <= SEARCH_KM else None


def names_for(spec):
    return list(WAV.keys()) if spec['kind'] == 'wav' else PHY


def mask_var(spec, ds):
    if spec['kind'] == 'wav': return 'VHM0'
    return 'thetao' if 'thetao' in ds else list(ds.data_vars)[0]


def store(spec, o, tsec, vals, y, x, lats, lons):
    """vals: {variable: array(T)} de una celda → filas horarias del punto."""
    if spec['kind'] == 'wav' or o['gridLat'] is None:
        o['gridLat'], o['gridLon'] = round(float(lats[y]), 4), round(float(lons[x]), 4)
    for j, t in enumerate(tsec):
        row = o['rows'].setdefault(int(t), {})
        def val(n):
            a = vals.get(n)
            if a is None: return None
            v = float(a[j]); return v if math.isfinite(v) else None
        if spec['kind'] == 'wav':
            for src, dst in WAV.items():
                v = val(src)
                if v is not None: row[dst] = round(v, 2)
        else:
            v = val('thetao')
            if v is not None: row['sst'] = round(v, 1)
            u, w = val('uo'), val('vo')
            if u is not None and w is not None:
                row['curVel'] = round(math.hypot(u, w) * 3.6, 2)                    # m/s → km/h
                row['curDir'] = round((math.degrees(math.atan2(u, w)) + 360) % 360)  # hacia dónde va
            z = val('zos')
            if z is not None and spec['tide']: row['seaLevel'] = round(z, 3)        # solo con marea incluida (IBI)


def hours_of(ds):
    import numpy as np
    return (ds['time'].values.astype('datetime64[s]').astype('int64') // 3600) * 3600  # medias horarias → inicio de hora


def extract_maps(spec, pts, out, opener, bbox, start, end, stats):
    """Muchos puntos: instante a instante (un trozo = un mapa) y variable a variable."""
    import numpy as np
    from concurrent.futures import ThreadPoolExecutor
    ds = squeeze(opener(spec['id'], names_for(spec), bbox, start, end, 'arco-geo-series'))
    names = [n for n in names_for(spec) if n in ds.data_vars]
    mv = mask_var(spec, ds)
    if mv not in names: raise Fail('client', f"{spec['id']}: falta la variable {mv}")
    lats, lons = ds['latitude'].values, ds['longitude'].values
    mask = np.isfinite(ds[mv].isel(time=0).values); stats['reads'] += 1
    cells = [nearest_sea(mask, lats, lons, p['lat'], p['lon']) for p in pts]
    del mask
    idx = [i for i, c in enumerate(cells) if c is not None]
    if not idx: return
    ys = np.array([cells[i][0] for i in idx]); xs = np.array([cells[i][1] for i in idx])
    tsec = hours_of(ds); T = len(tsec)
    res = {n: np.full((T, len(idx)), np.nan, dtype='f4') for n in names}

    def read(job):
        n, t = job
        slab = ds[n].isel(time=t).values          # un trozo (un mapa), solo la zona pedida
        return n, t, slab[ys, xs].astype('f4')
    with ThreadPoolExecutor(THREADS) as ex:
        for n, t, v in ex.map(read, [(n, t) for n in names for t in range(T)]):
            res[n][t] = v; stats['reads'] += 1
            stats['peakMB'] = max(stats['peakMB'], rss_mb())
    for k, i in enumerate(idx):
        store(spec, out[i], tsec, {n: res[n][:, k] for n in names}, cells[i][0], cells[i][1], lats, lons)
        out[i]['searchedSea'] = True
    for i, c in enumerate(cells):
        if c is None: out[i]['searchedSea'] = True


def extract_series(spec, pts, out, opener, bbox, start, end, stats):
    """Pocos puntos: una ventana pequeña alrededor de cada uno (trozos de 16×16 celdas con toda la serie)."""
    import numpy as np
    ds = squeeze(opener(spec['id'], names_for(spec), bbox, start, end, 'arco-time-series'))
    names = [n for n in names_for(spec) if n in ds.data_vars]
    mv = mask_var(spec, ds)
    if mv not in names: raise Fail('client', f"{spec['id']}: falta la variable {mv}")
    lats, lons = ds['latitude'].values, ds['longitude'].values
    tsec = hours_of(ds)
    for i, p in enumerate(pts):
        out[i]['searchedSea'] = True
        if not len(lats) or not len(lons): continue
        dlat = abs(float(lats[1] - lats[0])) if len(lats) > 1 else 0.03
        w = max(1, int(math.ceil((SEARCH_KM / 111.0) / dlat))) + 1
        iy = int(np.abs(lats - p['lat']).argmin()); ix = int(np.abs(lons - p['lon']).argmin())
        y0, y1 = max(0, iy - w), min(len(lats), iy + w + 1); x0, x1 = max(0, ix - 2 * w), min(len(lons), ix + 2 * w + 1)
        win = ds[mv].isel(latitude=slice(y0, y1), longitude=slice(x0, x1)).values; stats['reads'] += 1
        cell = nearest_sea(np.isfinite(win[0]), lats[y0:y1], lons[x0:x1], p['lat'], p['lon'])
        if cell is None: continue
        y, x = cell[0] + y0, cell[1] + x0
        vals = {mv: win[:, cell[0], cell[1]]}
        for n in names:
            if n == mv: continue
            vals[n] = ds[n].isel(latitude=y, longitude=x).values; stats['reads'] += 1
        stats['peakMB'] = max(stats['peakMB'], rss_mb())
        store(spec, out[i], tsec, vals, y, x, lats, lons)


def main():
    t_start = time.time()
    req = json.load(sys.stdin)
    pts = req['points']; region = req.get('region', 'ibi')
    if region == 'ibi' and not any(26.2 <= p['lat'] <= 56 and -19 <= p['lon'] <= 5 for p in pts):
        raise Fail('coverage', 'fuera del área IBI')
    m = 0.25
    bbox = (min(p['lat'] for p in pts) - m, max(p['lat'] for p in pts) + m, min(p['lon'] for p in pts) - m, max(p['lon'] for p in pts) + m)
    import datetime as dt
    from zoneinfo import ZoneInfo
    now = dt.datetime.now(dt.timezone.utc)
    # Desde la medianoche de hoy (hora peninsular, -1 h: sirve también para Canarias) → mareas del día; hasta +74 h.
    local = now.astimezone(ZoneInfo('Europe/Madrid'))
    start = (local.replace(hour=0, minute=0, second=0, microsecond=0) - dt.timedelta(hours=1)).astimezone(dt.timezone.utc)
    end = now + dt.timedelta(hours=74)  # 2 actualizaciones al día: margen para cubrir +49 h aunque falle una ronda
    start, end = start.strftime('%Y-%m-%dT%H:00:00'), end.strftime('%Y-%m-%dT%H:00:00')
    out = [{'gridLat': None, 'gridLon': None, 'rows': {}, 'searchedSea': False} for _ in pts]
    opener = open_fake if FAKE else open_real
    if not FAKE and not os.environ.get('COPERNICUSMARINE_SERVICE_USERNAME'):
        raise Fail('auth', 'faltan COPERNICUS_USERNAME y COPERNICUS_PASSWORD')
    mode = 'series' if len(pts) <= GEO_MAX_POINTS or region != 'ibi' else 'maps'
    stats = {'reads': 0, 'peakMB': rss_mb(), 'mode': mode}
    warn = []
    for spec in DATASETS[region]:
        try:
            (extract_series if mode == 'series' else extract_maps)(spec, pts, out, opener, bbox, start, end, stats)
        except Fail as f:
            if spec['kind'] == 'wav': raise  # sin oleaje no tiene sentido seguir con este proveedor
            warn.append(str(f))  # sin física: se devuelve el oleaje y lo demás queda «sin datos»
        except MemoryError:
            raise Fail('memory', 'memoria insuficiente al leer Copernicus')
    keys = ['waveHeight', 'waveDir', 'wavePeriod', 'swellHeight', 'swellDir', 'swellPeriod', 'sst', 'curVel', 'curDir', 'seaLevel']
    # Formato por columnas (horas + una lista por variable): unas 3 veces más pequeño que una lista de objetos,
    # para que el servidor Node gaste poca memoria al leerlo. Las variables sin ningún dato no se envían.
    results = []
    for o in out:
        ts = sorted(o['rows'])
        cols = {k: [o['rows'][t].get(k) for t in ts] for k in keys}
        cols = {k: v for k, v in cols.items() if any(x is not None for x in v)}
        results.append({'gridLat': o['gridLat'], 'gridLon': o['gridLon'], 't': ts, 'v': cols, 'searchedSea': o['searchedSea'],
                        'hasData': any(x is not None for x in cols.get('waveHeight', []) + cols.get('sst', []))})
    stats['peakMB'] = round(max(stats['peakMB'], rss_mb()))
    print(json.dumps({'ok': True, 'results': results, 'warnings': warn, 'seconds': round(time.time() - t_start, 1), 'stats': stats}, separators=(',', ':')))


if __name__ == '__main__':
    try:
        main()
    except Fail as f:
        print(json.dumps({'ok': False, 'kind': f.kind, 'message': str(f)}))
    except MemoryError:
        print(json.dumps({'ok': False, 'kind': 'memory', 'message': 'memoria insuficiente al leer Copernicus'}))
    except Exception as e:
        print(json.dumps({'ok': False, 'kind': 'server', 'message': f'{type(e).__name__}: {str(e)[:300]}', 'trace': traceback.format_exc()[-800:]}))

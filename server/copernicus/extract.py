#!/usr/bin/env python3
"""MARCHECK — extracción de previsiones marinas de Copernicus Marine para una lista de puntos.

Lo ejecuta el servidor (server/data/providers/copernicus.js) como proceso aparte: lee por la entrada estándar
{"points": [{"lat": .., "lon": ..}, ...], "region": "ibi" | "global"} y escribe por la salida estándar
{"ok": true, "results": [{gridLat, gridLon, series: [{t, waveHeight, ...}], hasData}, ...]}
o {"ok": false, "kind": "auth" | "server" | "timeout" | "client", "message": "..."}.

Fuente: Copernicus Marine Service (gratuito con registro; uso comercial permitido citando la fuente).
  · IBI (Iberia-Vizcaya-Irlanda, 26–56° N, 19° O–5° E: toda España, Canarias y Baleares incluidas)
      Oleaje horario 1/36°: VHM0, VMDR, VTPK, VHM0_SW1, VMDR_SW1, VTM01_SW1
      Física horaria 1/36° (con marea): thetao (temperatura del agua), uo/vo (corriente), zos (nivel del mar)
  · GLOBAL (alternativa en la misma plataforma): oleaje cada 3 h a 1/12°, física horaria a 1/12°.
    Su nivel del mar NO incluye la marea astronómica, así que no se usa para mareas (quedan «sin datos»).
Para cada punto se toma la celda de MAR más cercana (las celdas de tierra no tienen datos) dentro de ~12 km.
Nunca se rellenan huecos: lo que el modelo no da sale como null.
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
FAKE = os.environ.get('COPERNICUS_FAKE') == '1'  # solo pruebas automáticas: datos sintéticos, nunca en producción


def km(a, b, c, d):
    r = math.pi / 180
    x = math.sin((c - a) * r / 2) ** 2 + math.cos(a * r) * math.cos(c * r) * math.sin((d - b) * r / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(x))


class Fail(Exception):
    def __init__(self, kind, message):
        super().__init__(message); self.kind = kind


# ---------- apertura de los datos ----------
def open_real(ds_id, bbox, start, end, service):
    import copernicusmarine as cm
    try:
        return cm.open_dataset(
            dataset_id=ds_id, minimum_longitude=bbox[2], maximum_longitude=bbox[3], minimum_latitude=bbox[0], maximum_latitude=bbox[1],
            start_datetime=start, end_datetime=end, service=service,
            username=os.environ.get('COPERNICUSMARINE_SERVICE_USERNAME'), password=os.environ.get('COPERNICUSMARINE_SERVICE_PASSWORD'))
    except cm.InvalidUsernameOrPassword as e:
        raise Fail('auth', 'usuario o contraseña de Copernicus Marine no válidos')
    except cm.CouldNotConnectToAuthenticationSystem as e:
        raise Fail('server', 'no se puede conectar con el sistema de acceso de Copernicus Marine')
    except Exception as e:  # dataset retirado o renombrado, red, servidor…
        msg = f'{type(e).__name__}: {str(e)[:200]}'
        kind = 'client' if 'not found' in msg.lower() or 'DatasetNotFound' in msg or 'DatasetVersion' in msg else 'server'
        raise Fail(kind, f'{ds_id}: {msg}')


def open_fake(ds_id, bbox, start, end, service):
    """Datos sintéticos con la misma estructura que Copernicus (perezosos, como los reales)."""
    import numpy as np, xarray as xr, dask.array as da, urllib.request
    mock = os.environ.get('COPERNICUS_FAKE_URL')
    if mock:  # el simulador decide si «Copernicus» funciona, está caído o rechaza la clave
        mode = urllib.request.urlopen(f'{mock}/cmems?ds={ds_id}', timeout=5).read().decode()
        if mode == 'auth': raise Fail('auth', 'usuario o contraseña de Copernicus Marine no válidos')
        if mode in ('down', '503', '500', '502'): raise Fail('server', f'{ds_id}: servicio no disponible ({mode})')
        if mode == 'timeout': time.sleep(3600)
    glo = '_glo_' in ds_id
    step = 0.083 if glo else 0.05
    lat = np.round(np.arange(math.floor(bbox[0]) - 0.5, bbox[1] + 0.5, step), 4)
    lon = np.round(np.arange(math.floor(bbox[2]) - 0.5, bbox[3] + 0.5, step), 4)
    hours = 3 if ('wav' in ds_id and glo) else 1
    t0 = int(time.time() // 3600 * 3600) - 26 * 3600
    off = 1800 if ds_id.endswith('-m') else 0  # medias horarias: marcadas a la media hora, como en Copernicus
    times = np.array([np.datetime64(t0 + i * 3600 * hours + off, 's') for i in range(int(106 / hours))])
    LAT, LON = lat[:, None], lon[None, :]
    land = ((np.round(LAT * 20).astype(int) + np.round(LON * 20).astype(int)) % 4 == 0)  # celdas de «tierra»

    def field(fn):
        def f(block, block_info=None):
            (t0_, t1_), (y0, y1), (x0, x1) = block_info[0]['array-location']
            ti = np.arange(t0_, t1_, dtype='f8')[:, None, None]
            la, lo = lat[y0:y1][None, :, None], lon[x0:x1][None, None, :]
            v = (fn(ti * hours, la, lo) + 0 * la + 0 * lo + 0 * ti).astype('f4')
            return np.where(land[y0:y1, x0:x1][None], np.float32('nan'), v)
        base = da.zeros((len(times), len(lat), len(lon)), chunks=(len(times), 40, 40), dtype='f4')
        return base.map_blocks(f, dtype='f4')
    seed = lambda la, lo: np.abs(np.sin(la * 12.9898 + lo * 78.233))
    if 'wav' in ds_id:
        vars_ = {
            'VHM0': field(lambda t, la, lo: 0.4 + seed(la, lo) * 1.6 + 0.3 * np.sin(t / 6)),
            'VMDR': field(lambda t, la, lo: (seed(la, lo) * 360) + 0 * t), 'VTPK': field(lambda t, la, lo: 6 + seed(la, lo) * 7 + 0 * t),
            'VHM0_SW1': field(lambda t, la, lo: 0.3 + seed(la, lo) + 0 * t), 'VMDR_SW1': field(lambda t, la, lo: seed(la, lo) * 300 + 0 * t),
            'VTM01_SW1': field(lambda t, la, lo: 8 + seed(la, lo) * 6 + 0 * t),
        }
    else:
        vars_ = {
            'thetao': field(lambda t, la, lo: 14 + (44 - la) * 0.6 + 0 * t), 'uo': field(lambda t, la, lo: 0.2 + 0 * t + 0 * la),
            'vo': field(lambda t, la, lo: 0.1 + 0 * t + 0 * la), 'zos': field(lambda t, la, lo: 1.2 * np.sin(2 * np.pi * t / 12.42) + 0 * la),
        }
    return xr.Dataset({k: (('time', 'latitude', 'longitude'), v) for k, v in vars_.items()}, coords={'time': times, 'latitude': lat, 'longitude': lon})


# ---------- extracción ----------
def squeeze(ds):
    for d in ('depth', 'elevation'):
        if d in ds.dims: ds = ds.isel({d: 0})
    return ds


def nearest_sea(mask, lats, lons, la, lo):
    """Índices de la celda con datos más cercana (≤ SEARCH_KM) o None."""
    import numpy as np
    iy = int(np.abs(lats - la).argmin()); ix = int(np.abs(lons - lo).argmin())
    dy = max(1, int(math.ceil((SEARCH_KM / 111.0) / abs(lats[1] - lats[0]))))
    dx = max(1, int(math.ceil((SEARCH_KM / (111.0 * max(0.2, math.cos(math.radians(la))))) / abs(lons[1] - lons[0]))))
    best, bd = None, 1e9
    for y in range(max(0, iy - dy), min(len(lats), iy + dy + 1)):
        for x in range(max(0, ix - dx), min(len(lons), ix + dx + 1)):
            if not mask[y, x]: continue
            d = km(la, lo, float(lats[y]), float(lons[x]))
            if d < bd: best, bd = (y, x), d
    return best if bd <= SEARCH_KM else None


def extract(spec, pts, bbox, start, end, opener, out):
    import numpy as np, xarray as xr
    # 1) máscara de mar con el primer instante (servicio por mapas: barato para un área grande)
    geo = squeeze(opener(spec['id'], bbox, start, end, 'arco-geo-series'))
    first = 'VHM0' if spec['kind'] == 'wav' else ('thetao' if 'thetao' in geo else list(geo.data_vars)[0])
    if first not in geo: raise Fail('client', f"{spec['id']}: falta la variable {first}")
    mask = np.isfinite(geo[first].isel(time=0).values)
    lats, lons = geo['latitude'].values, geo['longitude'].values
    cells = [nearest_sea(mask, lats, lons, p['lat'], p['lon']) for p in pts]
    idx = [i for i, c in enumerate(cells) if c is not None]
    if not idx: return
    # 2) series temporales de todas las celdas elegidas de una vez (servicio por series: barato por punto)
    ts = squeeze(opener(spec['id'], bbox, start, end, 'arco-time-series'))
    names = [v for v in (WAV.keys() if spec['kind'] == 'wav' else PHY) if v in ts.data_vars]
    ys = xr.DataArray([cells[i][0] for i in idx], dims='p'); xs = xr.DataArray([cells[i][1] for i in idx], dims='p')
    sub = ts[names].isel(latitude=ys, longitude=xs).load()
    tsec = (sub['time'].values.astype('datetime64[s]').astype('int64') // 3600) * 3600  # medias horarias → inicio de la hora
    for k, i in enumerate(idx):
        o = out[i]
        y, x = cells[i]
        if spec['kind'] == 'wav' or o['gridLat'] is None:
            o['gridLat'], o['gridLon'] = round(float(lats[y]), 4), round(float(lons[x]), 4)
        for j, t in enumerate(tsec):
            row = o['rows'].setdefault(int(t), {})
            def val(n):
                if n not in names: return None
                v = float(sub[n].values[j, k]) if sub[n].ndim == 2 else float(sub[n].values[j])
                return None if not math.isfinite(v) else v
            if spec['kind'] == 'wav':
                for src, dst in WAV.items():
                    v = val(src)
                    if v is not None: row[dst] = round(v, 2)
            else:
                v = val('thetao')
                if v is not None: row['sst'] = round(v, 1)
                u, w = val('uo'), val('vo')
                if u is not None and w is not None:
                    row['curVel'] = round(math.hypot(u, w) * 3.6, 2)               # m/s → km/h
                    row['curDir'] = round((math.degrees(math.atan2(u, w)) + 360) % 360)  # hacia dónde va
                z = val('zos')
                if z is not None and spec['tide']: row['seaLevel'] = round(z, 3)   # solo con marea incluida (IBI)


def main():
    t_start = time.time()
    req = json.load(sys.stdin)
    pts = req['points']; region = req.get('region', 'ibi')
    if region == 'ibi':
        bad = [p for p in pts if not (26.2 <= p['lat'] <= 56 and -19 <= p['lon'] <= 5)]
        if len(bad) == len(pts): raise Fail('coverage', 'fuera del área IBI')
    m = 0.2
    bbox = (min(p['lat'] for p in pts) - m, max(p['lat'] for p in pts) + m, min(p['lon'] for p in pts) - m, max(p['lon'] for p in pts) + m)
    now = int(time.time())
    import datetime as dt
    start = dt.datetime.fromtimestamp(now - 26 * 3600, dt.timezone.utc).strftime('%Y-%m-%dT%H:00:00')
    end = dt.datetime.fromtimestamp(now + 80 * 3600, dt.timezone.utc).strftime('%Y-%m-%dT%H:00:00')
    out = [{'gridLat': None, 'gridLon': None, 'rows': {}} for _ in pts]
    opener = open_fake if FAKE else open_real
    if not FAKE and not os.environ.get('COPERNICUSMARINE_SERVICE_USERNAME'):
        raise Fail('auth', 'faltan COPERNICUS_USERNAME y COPERNICUS_PASSWORD')
    warn = []
    for spec in DATASETS[region]:
        try:
            extract(spec, pts, bbox, start, end, opener, out)
        except Fail as f:
            if spec['kind'] == 'wav': raise  # sin oleaje no tiene sentido seguir con este proveedor
            warn.append(str(f))  # sin física: se devuelve el oleaje y lo demás queda «sin datos»
    results = []
    keys = ['waveHeight', 'waveDir', 'wavePeriod', 'swellHeight', 'swellDir', 'swellPeriod', 'sst', 'curVel', 'curDir', 'seaLevel']
    for o in out:
        series = [{'t': t, **{k: r.get(k) for k in keys}} for t, r in sorted(o['rows'].items())]
        results.append({'gridLat': o['gridLat'], 'gridLon': o['gridLon'], 'series': series,
                        'hasData': any(s['waveHeight'] is not None or s['sst'] is not None for s in series)})
    print(json.dumps({'ok': True, 'results': results, 'warnings': warn, 'seconds': round(time.time() - t_start, 1)}, separators=(',', ':')))


if __name__ == '__main__':
    try:
        main()
    except Fail as f:
        print(json.dumps({'ok': False, 'kind': f.kind, 'message': str(f)}))
    except Exception as e:
        print(json.dumps({'ok': False, 'kind': 'server', 'message': f'{type(e).__name__}: {str(e)[:300]}', 'trace': traceback.format_exc()[-800:]}))

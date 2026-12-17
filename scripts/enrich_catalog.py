#!/usr/bin/env python3
"""MARCHECK — construye data/beaches.json combinando fuentes reales (no se inventa ningún nombre ni coordenada).

  · Nombres y coordenadas: playas con nombre de OpenStreetMap (archivo JSON con name, lat, lon; p. ej. la
    salida de scripts/build-catalog.mjs o un volcado de Overpass natural=beach).
  · Municipio: límites municipales del IGN (TopoJSON de es-atlas, código INE). El punto se cruza con el
    polígono; si cae en el mar (la línea de costa está simplificada) se usa el municipio cuyo límite está
    más cerca, como máximo a 3 km, y se marca como «cercano».
  · Provincia, comunidad autónoma, isla y municipio costero: tablas oficiales del INE (repositorio datos-referencia).

Uso:
  python3 -I scripts/enrich_catalog.py --osm playas_osm.json --topo municipalities.json \
      --ine-dir ruta/direcciones --featured data/catalog.json --out data/beaches.json
"""
import argparse, csv, json, math, re, sys, unicodedata
from collections import Counter, defaultdict

csv.field_size_limit(10**9)
ap = argparse.ArgumentParser()
ap.add_argument('--osm', required=True); ap.add_argument('--topo', required=True)
ap.add_argument('--ine-dir', required=True); ap.add_argument('--featured', required=True)
ap.add_argument('--out', required=True); ap.add_argument('--source-note', default='OpenStreetMap')
a = ap.parse_args()

def norm(s):
    s = unicodedata.normalize('NFD', s or '').encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z0-9]+', ' ', s).strip()

def slug(s): return norm(s).replace(' ', '-')

# ---------- INE ----------
D = a.ine_dir.rstrip('/')
ccaa = {r['ccaa_code']: r['ccaa'] for r in csv.DictReader(open(f'{D}/comunidades_es.csv', encoding='utf-8'))}
prov = {r['province_code']: (r['province'], ccaa.get(r['ccaa_code'], '')) for r in csv.DictReader(open(f'{D}/provincias_es.csv', encoding='utf-8'))}
muni = {r['municipality_code']: r for r in csv.DictReader(open(f'{D}/municipios_es.csv', encoding='utf-8'))}
PROV_NAME = {'Araba/Álava': 'Álava', 'Alicante/Alacant': 'Alicante', 'Castellón/Castelló': 'Castellón', 'Valencia/València': 'Valencia',
             'Balears, Illes': 'Illes Balears', 'Palmas, Las': 'Las Palmas', 'Coruña, A': 'A Coruña', 'Rioja, La': 'La Rioja'}
CCAA_NAME = {'Comunitat Valenciana': 'Comunitat Valenciana', 'Balears, Illes': 'Illes Balears', 'Asturias, Principado de': 'Principado de Asturias',
             'Murcia, Región de': 'Región de Murcia', 'Rioja, La': 'La Rioja', 'Madrid, Comunidad de': 'Comunidad de Madrid', 'Navarra, Comunidad Foral de': 'Comunidad Foral de Navarra'}
ISLAND_NAME = {'Ibiza': 'Eivissa'}

# ---------- IGN (TopoJSON) ----------
t = json.load(open(a.topo))
(sx, sy), (tx, ty) = t['transform']['scale'], t['transform']['translate']
arcs = []
for arc in t['arcs']:
    x = y = 0; pts = []
    for dx, dy in arc:
        x += dx; y += dy; pts.append((x * sx + tx, y * sy + ty))
    arcs.append(pts)
def ring(ids):
    pts = []
    for i in ids:
        p = arcs[i] if i >= 0 else arcs[~i][::-1]
        pts.extend(p if not pts else p[1:])
    return pts
polys = []  # (code, rings, bbox)
for g in t['objects']['municipalities']['geometries']:
    if g['type'] == 'Polygon': parts = [g['arcs']]
    elif g['type'] == 'MultiPolygon': parts = g['arcs']
    else: continue
    for p in parts:
        rs = [ring(r) for r in p]
        xs = [q[0] for q in rs[0]]; ys = [q[1] for q in rs[0]]
        polys.append((g['id'], rs, (min(xs), min(ys), max(xs), max(ys))))

def inside(x, y, r):
    c = False; j = len(r) - 1
    for i in range(len(r)):
        xi, yi = r[i]; xj, yj = r[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi + 1e-15) + xi: c = not c
        j = i
    return c

def km(lat1, lon1, lat2, lon2):
    r = math.pi / 180
    h = math.sin((lat2 - lat1) * r / 2) ** 2 + math.cos(lat1 * r) * math.cos(lat2 * r) * math.sin((lon2 - lon1) * r / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(h))

def seg_km(lat, lon, a1, a2):  # distancia aproximada punto-segmento (proyección local)
    k = math.cos(math.radians(lat))
    px, py = lon * k, lat; x1, y1 = a1[0] * k, a1[1]; x2, y2 = a2[0] * k, a2[1]
    dx, dy = x2 - x1, y2 - y1; L = dx * dx + dy * dy
    u = 0 if L == 0 else max(0, min(1, ((px - x1) * dx + (py - y1) * dy) / L))
    return math.hypot(px - (x1 + u * dx), py - (y1 + u * dy)) * 111.2

def locate(lat, lon):
    for code, rs, (x0, y0, x1, y1) in polys:
        if x0 <= lon <= x1 and y0 <= lat <= y1 and inside(lon, lat, rs[0]) and not any(inside(lon, lat, h) for h in rs[1:]):
            return code, 0.0
    best, bd = None, 3.0
    for code, rs, (x0, y0, x1, y1) in polys:
        if lon < x0 - 0.05 or lon > x1 + 0.05 or lat < y0 - 0.04 or lat > y1 + 0.04: continue
        r = rs[0]
        for i in range(len(r) - 1):
            d = seg_km(lat, lon, r[i], r[i + 1])
            if d < bd: bd, best = d, code
    return (best, round(bd, 2)) if best else (None, None)

# ---------- OSM ----------
raw = json.load(open(a.osm))
raw = raw if isinstance(raw, list) else raw.get('places') or raw.get('elements') or []
stats = Counter(); out = []
for b in raw:
    name = (b.get('name') or '').strip()
    lat, lon = b.get('lat'), b.get('lon')
    if not name or not isinstance(lat, (int, float)) or not isinstance(lon, (int, float)):
        stats['sin nombre o coordenadas'] += 1; continue
    code, dkm = locate(lat, lon)
    if not code or code not in muni:
        stats['fuera de España o sin municipio a menos de 3 km'] += 1; continue
    m = muni[code]
    if m['coastal'] != '1':
        stats['municipio de interior (excluido)'] += 1; continue
    pname, cname = prov.get(m['province_code'], ('', ''))
    island = ISLAND_NAME.get(m['island'], m['island'])
    typ = 'cala' if re.match(r'^(cala|caló|calo|caleta|racó|raco)\b', name, re.I) else 'playa'
    out.append({
        'id': 'osm-' + slug(name + ' ' + m['municipality'])[:60], 'name': name, 'alt': list(b.get('alt') or []),
        'muni': m['municipality'], 'muniCode': code, 'muniNear': dkm > 0, 'prov': PROV_NAME.get(pname, pname), 'ccaa': CCAA_NAME.get(cname, cname),
        'island': island, 'lat': round(lat, 5), 'lon': round(lon, 5), 'type': typ, 'src': 'osm',
    })
    stats['incorporados (antes de duplicados)'] += 1

# ---------- duplicados ----------
out.sort(key=lambda e: (norm(e['name']), e['lat']))
ded = []
for e in out:
    # Mismo nombre: a menos de 600 m, o en el mismo municipio a menos de 3 km (playas dibujadas en varios trozos).
    d = next((o for o in ded[-30:] if norm(o['name']) == norm(e['name']) and (km(o['lat'], o['lon'], e['lat'], e['lon']) < 0.6
              or (o['muniCode'] == e['muniCode'] and km(o['lat'], o['lon'], e['lat'], e['lon']) < 3))), None)
    if d: stats['duplicados unidos'] += 1; continue
    ded.append(e)
ids = Counter()
for e in ded:
    ids[e['id']] += 1
    if ids[e['id']] > 1: e['id'] += f"-{ids[e['id']]}"

# Duplicados de los lugares destacados: se conservan los destacados y se añade el nombre de OSM como alternativo.
featured = json.load(open(a.featured))['places']
final = []
for e in ded:
    tw = next((f for f in featured if km(f['lat'], f['lon'], e['lat'], e['lon']) < 2.5 and (norm(f['name']) == norm(e['name']) or norm(e['name']) in norm(f['name']) or norm(f['name']) in norm(e['name']))), None)
    if tw: stats['coinciden con un destacado (se fusionan al cargar)'] += 1
    final.append(e)

json.dump({'_fuente': f'Nombres y coordenadas: {a.source_note} (© colaboradores de OpenStreetMap, ODbL). Municipio: límites municipales del IGN (CC BY 4.0, vía es-atlas). Provincia, comunidad e isla: INE.',
           'stats': dict(stats), 'places': final}, open(a.out, 'w'), ensure_ascii=False, separators=(',', ':'))
print(json.dumps(dict(stats), ensure_ascii=False, indent=1)); print('Total en el catálogo:', len(final))
by = Counter(e['ccaa'] for e in final)
for k, v in by.most_common(): print(f'  {k}: {v}')
print('Municipio asignado por cercanía (punto en el mar):', sum(e['muniNear'] for e in final))

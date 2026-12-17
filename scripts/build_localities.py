#!/usr/bin/env python3
"""MARCHECK — localidades costeras para buscar por zona («Punta Jandía», «Esquinzo», «Cofete»…).

Fuente: INE, nomenclátor de entidades de población (entidades singulares y núcleos), vía repositorio datos-referencia.
Se incluyen las entidades de municipios costeros que están a menos de 3 km de algún lugar del catálogo.
Coordenadas: las del núcleo (o la media de los núcleos) de cada entidad singular; el INE no da coordenadas a la entidad singular.
"""
import argparse, csv, json, os, re, sys
from collections import defaultdict
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from geo_es import Spain, km

ap = argparse.ArgumentParser()
ap.add_argument('--topo', required=True); ap.add_argument('--ine-dir', required=True); ap.add_argument('--root', default='.')
a = ap.parse_args(); R = a.root.rstrip('/')
es = Spain(a.topo, a.ine_dir)

LOWER = set('de del la las los el y d l da das do dos a o as os i en sa ses es s na les els lo al e'.split())
def title(s):
    s = s.strip()
    m = re.match(r'^(.*)\s+\(([^)]+)\)$', s)  # «OLIVA (LA)» → «LA OLIVA»
    if m: s = f'{m.group(2)} {m.group(1)}'
    words = re.split(r'(\s+|-|/|\')', s.lower())
    out = []; first = True
    for w in words:
        if not w.strip() or w in '-/\'': out.append(w); continue
        out.append(w if (w in LOWER and not first) else w[:1].upper() + w[1:]); first = False
    return re.sub(r"([DL])' ", r"\1'", ''.join(out))

places = json.load(open(f'{R}/data/beaches.json'))['places'] + json.load(open(f'{R}/data/catalog.json'))['places']
grid = defaultdict(list)
for p in places: grid[(round(p['lat'] / 0.05), round(p['lon'] / 0.05))].append(p)
def near_beach(lat, lon):
    gy, gx = round(lat / 0.05), round(lon / 0.05)
    return any(km(lat, lon, p['lat'], p['lon']) <= 3 for dy in (-1, 0, 1) for dx in (-1, 0, 1) for p in grid[(gy + dy, gx + dx)])

rows = list(csv.DictReader(open(f'{es.ine_dir}/entidades_poblacion_es.csv', encoding='utf-8')))
nuc = defaultdict(list)
for r in rows:
    if r['type'] == 'nucleo' and r['latitude']: nuc[r['code'][:9]].append(r)
out, seen = [], set()
for r in rows:
    if r['type'] not in ('singular', 'nucleo'): continue
    m = es.muni.get(r['municipality_code'])
    if not m or m['coastal'] != '1': continue
    if r['type'] == 'singular':
        ns = nuc.get(r['code'][:9]) or []
        if not ns: continue
        lat = sum(float(n['latitude']) for n in ns) / len(ns); lon = sum(float(n['longitude']) for n in ns) / len(ns)
    else:
        if not r['latitude'] or not r['longitude']: continue
        lat, lon = float(r['latitude']), float(r['longitude'])
    name = title(r['name'])
    key = (name.lower(), r['municipality_code'])
    if key in seen or not near_beach(lat, lon): continue
    seen.add(key)
    ad = es.admin(r['municipality_code']); ad.pop('coastal')
    out.append({'id': 'loc-' + r['code'], 'name': name, 'type': 'localidad', 'lat': round(lat, 5), 'lon': round(lon, 5), 'src': ['ine'], **ad})
json.dump({'_fuente': 'INE, nomenclátor de entidades de población (vía cristianemek/datos-referencia). Ver scripts/build_localities.py', 'places': out},
          open(f'{R}/data/localities.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print('Localidades costeras:', len(out))
for n in ['Punta Jandía', 'Puerto de la Cruz', 'Esquinzo', 'Morro Jable', 'Cofete']:
    print(' ', n, '→', [(x['name'], x['muni'], x['lat'], x['lon']) for x in out if x['name'] == n])

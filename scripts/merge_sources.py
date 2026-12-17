#!/usr/bin/env python3
"""MARCHECK — fusiona TODAS las fuentes del catálogo, elimina duplicados y asigna un estado de fiabilidad.

Fuentes (todas en data/sources/):
  · ign_ngbe/*.csv           IGN, Nomenclátor Geográfico Básico de España (tipo «Playa», código 6.2.2).
                             Un mismo identificador puede tener varios nombres oficiales (p. ej. castellano/euskera): se
                             guardan como nombres alternativos.
  · aemet_playas.csv         AEMET, listado oficial de playas con predicción.
  · osm_enriched.json        OpenStreetMap (natural=beach con nombre), con municipio según IGN/INE.
  · alias_documentados.csv   nombres alternativos con evidencia.
  · featured_base.json       lugares destacados de MARCHECK (coordenadas originales y punto de consulta en el agua).
Límites municipales: IGN (es-atlas). Provincia, comunidad, isla y municipio costero: INE.

Agrupación (duplicados): dos registros son el mismo lugar si su nombre «núcleo» coincide (sin «playa», «praia», «platja»,
artículos…) y están a ≤ 1 km, o a ≤ 2,5 km si uno es de AEMET (sus puntos son de referencia). Los nombres compuestos de AEMET
(«Riazor-Orzán») no absorben playas distintas.

Estados:
  · verificada → coinciden dos fuentes independientes (IGN+OSM, IGN+AEMET, AEMET+OSM) o es un punto oficial de AEMET cuya
                 coordenada cae en su municipio oficial.
  · abierta    → una sola fuente geográfica (IGN u OSM) sin contradicciones.
  · revisar    → datos incoherentes, nombre dudoso, municipio lejano o coordenadas aproximadas sin respaldo.

Uso: python3 -I scripts/merge_sources.py --topo …/municipalities.json --ine-dir …/direcciones
"""
import argparse, csv, glob, json, os, re, sys
from collections import Counter, defaultdict
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from geo_es import Spain, norm, core, km, GENERIC

GENERIC.update({'as', 'os', 'les', 'els', 'lo', 'na', 'hondartza', 'hondartzak', 'platjola', 'playazo', 'playon'})

ap = argparse.ArgumentParser()
ap.add_argument('--topo', required=True); ap.add_argument('--ine-dir', required=True); ap.add_argument('--root', default='.')
a = ap.parse_args()
R = a.root.rstrip('/'); S = f'{R}/data/sources'
es = Spain(a.topo, a.ine_dir)
stats = Counter()

def parts_of(name):
    ps = [p.strip() for p in re.split(r'\s*/\s*|\s+-\s+|-(?=[A-ZÁÉÍÓÚÑ])|,\s*|\s+y\s+', name) if p.strip()]
    return [p for p in dict.fromkeys(ps) if norm(p) != norm(name)]

def dms(s):
    m = re.match(r'\s*(-?)(\d+)º\s*(\d+)\'\s*(\d+)"', s)
    if not m: return None, 'formato no reconocido'
    sign = -1 if m.group(1) else 1; d, mi, se = int(m.group(2)), int(m.group(3)), int(m.group(4))
    return sign * (d + mi / 60 + se / 3600), (f'segundos fuera de rango ({se}) en el dato oficial' if se > 60 or mi >= 60 else None)

recs = []
# ---------- AEMET ----------
for r in csv.DictReader(open(f'{S}/aemet_playas.csv', encoding='utf-8'), delimiter=';'):
    lat, e1 = dms(r['LATITUD']); lon, e2 = dms(r['LONGITUD']); code = r['ID_MUNICIPIO'].zfill(5)
    problems = [p for p in (e1, e2) if p]
    if code not in es.muni: problems.append(f'código de municipio {code} no existe en el INE')
    else:
        d = es.dist_to_muni(lat, lon, code)
        if d > 2.0:
            loc, _ = es.locate(lat, lon)
            problems.append(f'la coordenada oficial cae a {d:.1f} km del municipio declarado ({r["NOMBRE_MUNICIPIO"]})' + (f', dentro de {es.muni[loc]["municipality"]}' if loc in es.muni else ''))
    recs.append({'src': 'aemet', 'id': 'aemet-' + r['ID_PLAYA'], 'aemetId': r['ID_PLAYA'], 'name': r['NOMBRE_PLAYA'].strip(),
                 'alt': parts_of(r['NOMBRE_PLAYA']), 'multi': len(parts_of(r['NOMBRE_PLAYA'])) > 1, 'lat': lat, 'lon': lon,
                 'ok': not problems, 'problems': problems, 'declared': code})
    stats['AEMET filas'] += 1
for r in csv.DictReader(open(f'{S}/alias_documentados.csv', encoding='utf-8'), delimiter=';'):
    for x in recs:
        if x.get('aemetId') == r['ID_AEMET'] and r['ALIAS'] not in x['alt']: x['alt'].append(r['ALIAS']); stats['alias documentados'] += 1

# ---------- IGN ----------
ign = defaultdict(lambda: {'names': []})
for f in sorted(glob.glob(f'{S}/ign_ngbe/*.csv')):
    for r in csv.DictReader(open(f, encoding='utf-8'), delimiter=';'):
        g = ign[r['id']]
        if r['etiqueta'].strip() and r['etiqueta'].strip() not in g['names']: g['names'].append(r['etiqueta'].strip())
        g['lat'], g['lon'] = float(r['lat']), float(r['lon'])
        stats['IGN filas leídas'] += 1
for i, g in ign.items():
    recs.append({'src': 'ign', 'id': 'ign-' + i, 'ignId': i, 'name': g['names'][0], 'alt': g['names'][1:], 'lat': g['lat'], 'lon': g['lon'], 'ok': True})
stats['IGN lugares (identificadores únicos)'] = len(ign)

# ---------- OSM ----------
ENGLISH = re.compile(r'\b(beach|bay|artificial|cove)\b', re.I)
for o in json.load(open(f'{S}/osm_enriched.json'))['places']:
    bad = ENGLISH.search(o['name'])
    recs.append({'src': 'osm', 'id': o['id'], 'name': o['name'], 'alt': list(o.get('alt') or []), 'lat': o['lat'], 'lon': o['lon'],
                 'ok': not bad, 'problems': ['nombre en inglés: puede no ser el topónimo oficial'] if bad else []})
    stats['OSM lugares'] += 1

# ---------- Agrupación ----------
grid = defaultdict(list)
for i, x in enumerate(recs): grid[(round(x['lat'] / 0.05), round(x['lon'] / 0.05))].append(i)
parent = list(range(len(recs)))
def find(i):
    while parent[i] != i: parent[i] = parent[parent[i]]; i = parent[i]
    return i
def names(x): return [x['name']] + ([] if x.get('multi') else x['alt'])
for i, x in enumerate(recs):
    gy, gx = round(x['lat'] / 0.05), round(x['lon'] / 0.05)
    cx = {core(n) for n in names(x)}
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            for j in grid[(gy + dy, gx + dx)]:
                if j <= i: continue
                y = recs[j]
                d = km(x['lat'], x['lon'], y['lat'], y['lon'])
                # Playas largas: el punto del IGN y el centro de OSM pueden estar a más de 1 km. Con el nombre idéntico se admite hasta 2 km.
                lim = 2.5 if 'aemet' in (x['src'], y['src']) else (2.0 if norm(x['name']) == norm(y['name']) else 1.0)
                if d > lim: continue
                if cx & {core(n) for n in names(y)}: parent[find(i)] = find(j)
clusters = defaultdict(list)
for i in range(len(recs)): clusters[find(i)].append(recs[i])

PRI = {'ign': 0, 'aemet': 1, 'osm': 2}
out = []
for members in clusters.values():
    members.sort(key=lambda m: PRI[m['src']])
    srcs = sorted({m['src'] for m in members}, key=lambda s: PRI[s])
    stats['duplicados unidos'] += len(members) - 1
    for s in srcs:
        n = sum(1 for m in members if m['src'] == s)
        if n > 1: stats[f'duplicados dentro de {s.upper()}'] += n - 1
    top = members[0]
    coord = next((m for m in members if m['src'] == 'ign'), None) or next((m for m in members if m['src'] == 'osm'), None) or top
    allnames = []
    for m in members:
        for n in [m['name']] + m['alt']:
            if n and n not in allnames: allnames.append(n)
    rec = {'id': top['id'], 'name': top['name'], 'alt': [n for n in allnames if n != top['name']], 'lat': round(coord['lat'], 5), 'lon': round(coord['lon'], 5),
           'type': 'cala' if re.match(r'^(cala|caló|calo|caleta|racó|raco)\b', norm(top['name'])) else 'playa', 'src': srcs}
    for m in members:
        if m.get('aemetId'): rec['aemetId'] = m['aemetId']
        if m.get('ignId'): rec.setdefault('ignIds', []).append(m['ignId'])
    code, d = es.locate(rec['lat'], rec['lon'])
    if code is None:
        decl = next((m['declared'] for m in members if m.get('declared') in es.muni), None)
        if decl: code, d = decl, None
    if code is None: stats['descartados: fuera de España o sin municipio a menos de 3 km'] += 1; continue
    ad = es.admin(code)
    if not ad.pop('coastal'): stats['descartados: municipio de interior (INE)'] += 1; continue
    rec.update(ad)
    # Fuentes «limpias»: registros sin problemas propios. Una fuente con datos incoherentes no cuenta para verificar.
    good = sorted({m['src'] for m in members if m['ok']}, key=lambda s: PRI[s])
    bad = [p for m in members if not m['ok'] for p in m.get('problems', [])]
    if d and d > 1.0: bad.append(f'municipio asignado por cercanía (a {d:.1f} km del límite municipal)')
    aemet_ok = any(m['src'] == 'aemet' and m['ok'] for m in members)
    SRCN = {'ign': 'IGN (Nomenclátor Geográfico Básico)', 'aemet': 'AEMET (listado oficial de playas)', 'osm': 'OpenStreetMap'}
    if len(good) >= 2:
        rec['status'] = 'verificada'; note = 'Coinciden ' + ' y '.join(SRCN[s] for s in good)
    elif aemet_ok and not bad:
        rec['status'] = 'verificada'; note = 'Listado oficial de AEMET; coordenada coherente con su municipio (límites IGN)'
    elif good and not bad:
        rec['status'] = 'abierta'; note = 'Solo en ' + SRCN[good[0]] + '; sin contrastar con otra fuente'
    elif good:
        rec['status'] = 'abierta'; note = 'Solo en ' + SRCN[good[0]] + '; otra fuente tiene datos incoherentes'
    else:
        rec['status'] = 'revisar'; note = 'Necesita comprobación'
    if bad:
        rec['notes'] = [note] + ['Aviso: ' + '; '.join(dict.fromkeys(bad))]
        if len(good) >= 1 and 'aemet' in srcs and not aemet_ok: rec['notes'].append('Se usan las coordenadas de ' + SRCN[coord['src']])
    else:
        rec['notes'] = [note]
    out.append(rec)

# ---------- Destacados ----------
base = json.load(open(f'{S}/featured_base.json'))
for f in base['places']:
    f.setdefault('qLat', f['lat']); f.setdefault('qLon', f['lon'])
    ft = set(core(f['name']).split())
    best = None; bd = 99
    for x in out:
        d = km(f['qLat'], f['qLon'], x['lat'], x['lon'])
        if d > 10: continue
        nn = [x['name']] + x['alt']
        exact = any(core(n) == core(f['name']) for n in nn)
        close = d <= 4 and any(core(n) and (core(n) in core(f['name']) or core(f['name']) in core(n)) for n in nn)
        overlap = d <= 1.5 and any(ft & set(core(n).split()) for n in nn)
        if (exact or close or overlap) and (d < bd or (best and best['status'] != 'verificada' and x['status'] == 'verificada')):
            best, bd = x, d
    if best:
        f['lat'], f['lon'] = best['lat'], best['lon']
        f['alt'] = sorted(set(f.get('alt', []) + [n for n in [best['name']] + best['alt'] if n != f['name']]))
        f['src'] = ['marcheck'] + best['src']; f['status'] = best['status']
        f['notes'] = ['Lugar destacado; coordenadas de las fuentes. ' + best['notes'][0]]
        for k in ('muni', 'muniCode', 'prov', 'ccaa', 'island', 'aemetId', 'ignIds'):
            if best.get(k): f[k] = best[k]
        best['_used'] = True; stats['destacados con respaldo'] += 1
    else:
        f['src'] = ['marcheck']; f['status'] = 'revisar'
        f['notes'] = ['Coordenadas aproximadas por MARCHECK: no se ha encontrado este lugar en ninguna fuente']
        stats['destacados sin respaldo'] += 1
json.dump(base, open(f'{R}/data/catalog.json', 'w'), ensure_ascii=False, indent=1)
final = [x for x in out if not x.pop('_used', False)]
json.dump({'_fuente': 'IGN (NGBE, CC BY 4.0), AEMET (listado oficial de playas), OpenStreetMap (ODbL), límites municipales IGN y tablas INE. Ver scripts/merge_sources.py.',
           'stats': dict(stats), 'places': final}, open(f'{R}/data/beaches.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print(json.dumps(dict(stats), ensure_ascii=False, indent=1))
print('Lugares (sin destacados):', len(final), dict(Counter(x['status'] for x in final)))
print('Por combinación de fuentes:', dict(Counter('+'.join(x['src']) for x in final)))

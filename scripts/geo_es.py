"""MARCHECK — utilidades geográficas comunes: límites municipales IGN (es-atlas) y tablas INE."""
import csv, json, math, re, unicodedata

csv.field_size_limit(10**9)

def norm(s):
    s = unicodedata.normalize('NFD', s or '').encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z0-9]+', ' ', s).strip()

GENERIC = set('playa playas praia praias platja platges platgeta playita plaia hondartza hondartzak cala calas calo caleta de del la las los el d l da das do dos des sa ses es en y i e a o puerto port porto s area'.split())

def core(s):
    t = norm(s).split(); k = [x for x in t if x not in GENERIC]
    return ' '.join(k or t)

def km(a1, o1, a2, o2):
    r = math.pi / 180
    h = math.sin((a2 - a1) * r / 2) ** 2 + math.cos(a1 * r) * math.cos(a2 * r) * math.sin((o2 - o1) * r / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(h))

PROV_NAME = {'Araba/Álava': 'Álava', 'Alicante/Alacant': 'Alicante', 'Castellón/Castelló': 'Castellón', 'Valencia/València': 'Valencia',
             'Balears, Illes': 'Illes Balears', 'Palmas, Las': 'Las Palmas', 'Coruña, A': 'A Coruña'}
CCAA_NAME = {'Balears, Illes': 'Illes Balears', 'Asturias, Principado de': 'Principado de Asturias', 'Murcia, Región de': 'Región de Murcia'}
ISLAND_NAME = {'Ibiza': 'Eivissa'}

class Spain:
    def __init__(self, topo_path, ine_dir):
        D = ine_dir.rstrip('/')
        ccaa = {r['ccaa_code']: r['ccaa'] for r in csv.DictReader(open(f'{D}/comunidades_es.csv', encoding='utf-8'))}
        self.prov = {r['province_code']: (r['province'], ccaa.get(r['ccaa_code'], '')) for r in csv.DictReader(open(f'{D}/provincias_es.csv', encoding='utf-8'))}
        self.muni = {r['municipality_code']: r for r in csv.DictReader(open(f'{D}/municipios_es.csv', encoding='utf-8'))}
        self.ine_dir = D
        t = json.load(open(topo_path))
        (sx, sy), (tx, ty) = t['transform']['scale'], t['transform']['translate']
        arcs = []
        for arc in t['arcs']:
            x = y = 0; pts = []
            for dx, dy in arc: x += dx; y += dy; pts.append((x * sx + tx, y * sy + ty))
            arcs.append(pts)
        def ring(ids):
            pts = []
            for i in ids:
                p = arcs[i] if i >= 0 else arcs[~i][::-1]; pts.extend(p if not pts else p[1:])
            return pts
        self.polys = []
        for g in t['objects']['municipalities']['geometries']:
            parts = [g['arcs']] if g['type'] == 'Polygon' else g['arcs'] if g['type'] == 'MultiPolygon' else []
            for p in parts:
                rs = [ring(r) for r in p]; xs = [q[0] for q in rs[0]]; ys = [q[1] for q in rs[0]]
                self.polys.append((g['id'], rs, (min(xs), min(ys), max(xs), max(ys))))

    def admin(self, code):
        m = self.muni[code]; p, c = self.prov.get(m['province_code'], ('', ''))
        return {'muni': m['municipality'], 'muniCode': code, 'prov': PROV_NAME.get(p, p), 'ccaa': CCAA_NAME.get(c, c),
                'island': ISLAND_NAME.get(m['island'], m['island']), 'coastal': m['coastal'] == '1'}

    @staticmethod
    def _inside(x, y, r):
        c = False; j = len(r) - 1
        for i in range(len(r)):
            xi, yi = r[i]; xj, yj = r[j]
            if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi + 1e-15) + xi: c = not c
            j = i
        return c

    @staticmethod
    def _seg_km(lat, lon, a1, a2):
        k = math.cos(math.radians(lat)); px, py = lon * k, lat; x1, y1 = a1[0] * k, a1[1]; x2, y2 = a2[0] * k, a2[1]
        dx, dy = x2 - x1, y2 - y1; L = dx * dx + dy * dy
        u = 0 if L == 0 else max(0, min(1, ((px - x1) * dx + (py - y1) * dy) / L))
        return math.hypot(px - (x1 + u * dx), py - (y1 + u * dy)) * 111.2

    def locate(self, lat, lon, maxkm=3.0):
        """(código INE, distancia km): 0 si el punto está dentro del municipio; si cae en el mar, el más cercano."""
        for c, rs, (x0, y0, x1, y1) in self.polys:
            if x0 <= lon <= x1 and y0 <= lat <= y1 and self._inside(lon, lat, rs[0]) and not any(self._inside(lon, lat, h) for h in rs[1:]):
                return c, 0.0
        best, bd = None, maxkm
        for c, rs, (x0, y0, x1, y1) in self.polys:
            if lon < x0 - 0.05 or lon > x1 + 0.05 or lat < y0 - 0.04 or lat > y1 + 0.04: continue
            r = rs[0]
            for i in range(len(r) - 1):
                d = self._seg_km(lat, lon, r[i], r[i + 1])
                if d < bd: bd, best = d, c
        return (best, round(bd, 2)) if best else (None, None)

    def dist_to_muni(self, lat, lon, code):
        best = 1e9
        for c, rs, _ in self.polys:
            if c != code: continue
            if self._inside(lon, lat, rs[0]) and not any(self._inside(lon, lat, h) for h in rs[1:]): return 0.0
            r = rs[0]
            for i in range(len(r) - 1): best = min(best, self._seg_km(lat, lon, r[i], r[i + 1]))
        return best

// Pruebas sobre el catálogo REAL (data/catalog.json + data/beaches.json).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildIndex, search, sameBeach } from '../public/search.js';

const featured = JSON.parse(fs.readFileSync(new URL('../data/catalog.json', import.meta.url))).places.map((f) => ({ ...f, featured: true, alt: [...(f.alt || [])] }));
const beaches = JSON.parse(fs.readFileSync(new URL('../data/beaches.json', import.meta.url))).places;
const all = [...featured];
for (const e of beaches) { const t = all.find((f) => sameBeach(f, e) && f.featured); if (t) t.alt.push(e.name); else all.push(e); }
const ix = buildIndex(all);
const top = (q) => search(ix, q, {}, 3)[0];

test('Cofete es la playa de Pájara (Fuerteventura), nunca una de Mallorca', () => {
  const r = top('Cofete');
  assert.equal(r.muni, 'Pájara'); assert.equal(r.island, 'Fuerteventura'); assert.ok(!r.approx);
  assert.ok(!search(ix, 'Cofete', {}, 5).some((e) => e.island === 'Mallorca'));
});
test('Fuerteventura: playas oficiales de AEMET presentes y verificadas', () => {
  for (const [q, m] of [['Ajuy', 'Pájara'], ['Morro Jable', 'Pájara'], ['Butihondo y El Matorral', 'Pájara'], ['Gran Tarajal', 'Tuineje'], ['Caleta de Fuste', 'Antigua']]) {
    const r = top(q); assert.equal(r.muni, m, q); assert.equal(r.status, 'verificada', q);
  }
  assert.equal(top('Butihondo').muni, 'Pájara');
});
test('nombres alternativos documentados', () => {
  assert.equal(top('Las Catedrales').muni, 'Ribadeo');
  assert.equal(top('Aguas Santas').muni, 'Ribadeo');
  assert.equal(top('Fuenterrabía').muni, 'Hondarribia');
});
test('cada lugar tiene estado, municipio y coordenadas; sin identificadores repetidos', () => {
  const ids = new Set();
  for (const e of all) {
    assert.ok(['verificada', 'abierta', 'revisar'].includes(e.status), e.name);
    assert.ok(Number.isFinite(e.lat) && Number.isFinite(e.lon), e.name);
    assert.ok(e.muni, e.name);
    assert.ok(!ids.has(e.id), 'id repetido ' + e.id); ids.add(e.id);
  }
});
test('datos oficiales incoherentes quedan «por comprobar» (no se dan por buenos)', () => {
  // Nogales (La Palma): la coordenada de AEMET está fuera de su municipio → no cuenta; queda verificada solo si IGN y OSM coinciden
  const nog = beaches.find((e) => e.aemetId === '3800302');
  assert.ok(nog.notes.some((n) => n.startsWith('Aviso:')));
  assert.ok(nog.src.includes('ign'));
  const bota = beaches.find((e) => e.name === 'La Bota' && e.src.length === 1);
  assert.equal(bota.status, 'revisar');
});

// ---- v1.5: IGN (Nomenclátor Geográfico Básico) + localidades del INE ----
const locs = JSON.parse(fs.readFileSync(new URL('../data/localities.json', import.meta.url))).places;
const locIx = buildIndex(locs);
const ISLAND_PROV = { 'Fuerteventura': 'Las Palmas', 'Lanzarote': 'Las Palmas', 'Gran Canaria': 'Las Palmas', 'La Graciosa': 'Las Palmas',
  'Tenerife': 'Santa Cruz de Tenerife', 'La Gomera': 'Santa Cruz de Tenerife', 'La Palma': 'Santa Cruz de Tenerife', 'El Hierro': 'Santa Cruz de Tenerife',
  'Mallorca': 'Illes Balears', 'Menorca': 'Illes Balears', 'Eivissa': 'Illes Balears', 'Ibiza': 'Illes Balears', 'Formentera': 'Illes Balears' };

test('playas del IGN que faltaban: La Turbia, Benijo, Playa del Silencio, Esquinzo, Matas Blancas', () => {
  for (const [q, m, isl] of [['La Turbia', 'Pájara', 'Fuerteventura'], ['Benijo', 'Santa Cruz de Tenerife', 'Tenerife'], ['Playa del Silencio', 'Cudillero', undefined],
    ['Esquinzo', 'La Oliva', 'Fuerteventura'], ['Matas Blancas', 'Pájara', 'Fuerteventura'], ['Morro de Potala', 'Pájara', 'Fuerteventura']]) {
    const r = top(q); assert.ok(r && !r.approx, q); assert.equal(r.muni, m, q); assert.equal(r.island || undefined, isl, q);
  }
});
test('«Punta Jandía» encuentra la localidad (INE) y, cerca de ella, las playas de la zona', () => {
  const l = search(locIx, 'Punta Jandía', {}, 3)[0];
  assert.equal(l.name, 'Punta Jandía'); assert.equal(l.muni, 'Pájara'); assert.equal(l.island, 'Fuerteventura');
  const near = all.filter((e) => Math.hypot(e.lat - l.lat, (e.lon - l.lon) * 0.88) < 0.11).map((e) => e.name);
  for (const n of ['Playa de la Turbia', 'Playa de Ojos', 'Playa el Puertito']) assert.ok(near.includes(n), n);
});
test('ninguna isla mezclada: cada isla está en su provincia', () => {
  for (const e of all) if (e.island && ISLAND_PROV[e.island]) assert.equal(e.prov, ISLAND_PROV[e.island], `${e.name} (${e.island})`);
});
test('nombres oficiales múltiples del IGN son alternativos del mismo lugar (Ea / Eako hondartza)', () => {
  const a = top('Playa de Ea'), b = top('Eako hondartza');
  assert.equal(a.id, b.id); assert.equal(a.muni, 'Ea');
});

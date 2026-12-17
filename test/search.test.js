import test from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, search, parseCoords, filterOptions, nearby, sameArea } from '../public/search.js';
import { parse, dedupe, query, PROVINCES } from '../scripts/build-catalog.mjs';

// Datos de PRUEBA con la forma de la salida de Overpass (no son datos reales del catálogo).
const overpass = { elements: [
  { type: 'way', id: 1, center: { lat: 43.40, lon: -4.10 }, tags: { natural: 'beach', name: 'Playa de La Turbia', alt_name: 'La Turbia' } },
  { type: 'area', id: 3600000001, tags: { boundary: 'administrative', admin_level: '8', name: 'Municipio A' } },
  { type: 'way', id: 2, center: { lat: 28.10, lon: -14.40 }, tags: { natural: 'beach', name: 'Playa de Cofete' } },
  { type: 'area', id: 3600000002, tags: { boundary: 'administrative', admin_level: '8', name: 'Pájara' } },
  { type: 'area', id: 3600000003, tags: { place: 'island', name: 'Fuerteventura' } },
  { type: 'node', id: 3, lat: 39.93, lon: 3.93, tags: { natural: 'beach', name: 'Cala Macarella', 'name:es': 'Cala Macarella', 'name:ca': 'Cala Macarella' } },
  { type: 'way', id: 4, center: { lat: 36.72, lon: -4.41 }, tags: { natural: 'beach', name: 'Playa de La Malagueta', 'name:es': 'Playa de La Malagueta' } },
  { type: 'way', id: 5, center: { lat: 28.14, lon: -15.44 }, tags: { natural: 'beach', name: 'Playa de Las Canteras' } },
  { type: 'way', id: 6, center: { lat: 28.141, lon: -15.441 }, tags: { natural: 'beach', name: 'Playa de Las Canteras' } }, // mismo arenal en dos trozos
  { type: 'way', id: 7, center: { lat: 41.0, lon: 1.0 }, tags: { leisure: 'marina', name: 'Port Esportiu' } },
  { type: 'way', id: 8, tags: { natural: 'beach' } }, // sin nombre: se descarta
] };

test('importador: lee municipio, isla, nombres alternativos y tipo; nunca inventa', () => {
  const r = parse(overpass, 'Prov', 'CCAA');
  const cof = r.find((x) => x.name === 'Playa de Cofete');
  assert.equal(cof.muni, 'Pájara');
  assert.equal(cof.island, 'Fuerteventura');
  assert.deepEqual(r.find((x) => x.name === 'Playa de La Turbia').alt, ['La Turbia']);
  assert.equal(r.find((x) => x.name === 'Cala Macarella').type, 'cala');
  assert.equal(r.find((x) => x.name === 'Port Esportiu').type, 'puerto');
  assert.equal(r.find((x) => x.name === 'Port Esportiu').muni, ''); // sin límite municipal → vacío
  assert.equal(r.length, 7);
  assert.equal(dedupe(r).length, 6);
  assert.match(query('C'), /ES-\(C\)/);
  assert.equal(PROVINCES.length, 24);
});

const list = dedupe(parse(overpass, 'Prov', 'CCAA')).map((e) => ({ ...e, prov: e.island ? 'Las Palmas' : 'Prov', ccaa: e.island ? 'Canarias' : 'CCAA' }));
const ix = buildIndex(list);
const first = (q, f) => search(ix, q, f)[0]?.name;

test('buscador: ejemplos del documento', () => {
  assert.equal(first('La Turbia'), 'Playa de La Turbia');
  assert.equal(first('Cofete'), 'Playa de Cofete');
  assert.equal(first('Las Canteras'), 'Playa de Las Canteras');
  assert.equal(first('La Malagueta'), 'Playa de La Malagueta');
  assert.equal(first('Cala Macarella'), 'Cala Macarella');
});

test('buscador: nombre parcial, sin tildes, con errata y con municipio', () => {
  assert.equal(first('macar'), 'Cala Macarella');
  assert.equal(first('playa cofete'), 'Playa de Cofete');
  assert.equal(first('malageta'), 'Playa de La Malagueta'); // una letra menos
  assert.equal(first('pajara'), 'Playa de Cofete');         // por municipio
  assert.equal(search(ix, 'zzzz').length, 0);
});

test('buscador: filtros por comunidad, provincia e isla', () => {
  assert.equal(search(ix, 'playa', { island: 'Fuerteventura' }).length, 1);
  assert.equal(search(ix, 'cofete', { ccaa: 'CCAA' }).length, 0);
  const o = filterOptions(list);
  assert.ok(o.ccaa.includes('Canarias'));
  assert.deepEqual(o.islands['Las Palmas'], ['Fuerteventura']);
  assert.ok(sameArea('Catalunya', 'Cataluña') && sameArea('Illes Balears', 'Islas Baleares') && !sameArea('Lugo', 'Huelva'));
});

test('coordenadas y cercanía', () => {
  assert.deepEqual(parseCoords('28.1, -14.4'), { lat: 28.1, lon: -14.4 });
  assert.deepEqual(parseCoords('28,1 -14,4'), { lat: 28.1, lon: -14.4 });
  const d = parseCoords(`28°06'00"N 14°24'00"W`); assert.ok(Math.abs(d.lat - 28.1) < 1e-9 && Math.abs(d.lon + 14.4) < 1e-9);
  assert.equal(parseCoords('hola'), null);
  assert.equal(nearby(list, 28.1, -14.4, 5)[0].name, 'Playa de Cofete');
});

test('duplicados entre idiomas: Praia/Playa/Platja de X se reconocen como el mismo lugar', async () => {
  const { sameBeach } = await import('../public/search.js');
  assert.ok(sameBeach({ name: 'Playa de Riazor', lat: 43.374, lon: -8.415 }, { name: 'Praia de Riazor', lat: 43.372, lon: -8.41 }));
  assert.ok(!sameBeach({ name: 'Playa de Riazor', lat: 43.374, lon: -8.415 }, { name: 'Praia de Orzán', lat: 43.373, lon: -8.405 }));
  assert.ok(!sameBeach({ name: 'Playa de la Concha', lat: 43.32, lon: -1.99 }, { name: 'Playa de la Concha', lat: 43.43, lon: -4.06 })); // lejos: distintas
});

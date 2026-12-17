// PESCA: enlaces oficiales por comunidad y asignación de la comunidad de cada lugar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FISH_REGS, FISH_STATE, regionOf, fishingBox } from '../public/fishing.js';

const OFFICIAL = /^https:\/\/([a-z0-9-]+\.)*(xunta\.gal|boe\.es|cantabria\.es|euskadi\.eus|gencat\.cat|gva\.es|carm\.es|juntadeandalucia\.es|caib\.es|gobiernodecanarias\.org|ceuta\.es|melilla\.es|mapa\.gob\.es|aemet\.es)\//;
const COASTAL = ['Galicia', 'Principado de Asturias', 'Cantabria', 'País Vasco', 'Cataluña', 'Comunitat Valenciana', 'Región de Murcia', 'Andalucía', 'Illes Balears', 'Canarias', 'Ceuta', 'Melilla'];

test('hay enlace oficial para cada comunidad costera y para Ceuta y Melilla', () => {
  for (const c of COASTAL) {
    const r = FISH_REGS.find((x) => x.ccaa === c);
    assert.ok(r && r.links.length, c);
    for (const [, u] of r.links) assert.match(u, OFFICIAL, `${c}: ${u}`);
  }
  for (const [, u] of FISH_STATE) assert.match(u, OFFICIAL, u);
});
test('cada lugar toma la normativa y la predicción costera de su comunidad', () => {
  assert.equal(regionOf({ ccaa: 'Canarias' }).ccaa, 'Canarias');
  assert.equal(regionOf({ region: 'Principado de Asturias', place: 'Cudillero · Asturias' }).ccaa, 'Principado de Asturias');
  assert.equal(regionOf({ place: 'Pájara · Fuerteventura · Las Palmas', region: 'Canarias' }).ccaa, 'Canarias');
  assert.equal(regionOf({ region: '' , place: 'Punto seleccionado' }), null);
});
const h = { esc: (s) => String(s ?? ''), fmt: (x, d) => x.toFixed(d), isNum: (x) => typeof x === 'number', tides: () => null, tFmt: () => '10:00', timeAgo: () => 'hace 5 min' };
test('Andalucía: Huelva y Cádiz → costa occidental; Málaga → oriental', () => {
  assert.match(fishingBox({ ccaa: 'Andalucía', prov: 'Cádiz' }, null, 'barco', h), /area=and1/);
  assert.match(fishingBox({ ccaa: 'Andalucía', prov: 'Málaga' }, null, 'barco', h), /area=and2/);
});
test('el recuadro muestra avisos, condiciones y «Sin datos» cuando falta un dato', () => {
  const v = { ccaa: 'Galicia', warnings: [{ level: 'naranja', phenomenon: 'costeros', zone: 'Litoral sur de A Coruña' }] };
  const html = fishingBox(v, { wind: 20, gust: null, waveHeight: 1.5, wavePeriod: 9, curVel: 0.4 }, 'costa', h);
  assert.match(html, /Información importante antes de salir a pescar/);
  assert.match(html, /Hay 1 aviso oficial/);
  assert.match(html, /Rachas<\/dt><dd><span class="muted">Sin datos/);
  assert.match(html, /area=gal1/);
  assert.match(html, /sede\.xunta\.gal/);
});
test('alta mar: Canarias al sur de 35º N; Cádiz y Galicia al norte de 30º N; Baleares en el Mediterráneo', () => {
  assert.match(fishingBox({ ccaa: 'Canarias' }, null, 'barco', h), /area=atl2/);
  assert.match(fishingBox({ ccaa: 'Andalucía', prov: 'Cádiz' }, null, 'barco', h), /area=atl1/);
  assert.match(fishingBox({ ccaa: 'Galicia' }, null, 'barco', h), /area=atl1/);
  assert.match(fishingBox({ ccaa: 'Illes Balears' }, null, 'barco', h), /area=med1/);
});

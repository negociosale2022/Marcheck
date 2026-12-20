// Causa raíz del reinicio en Render (v2.1): la lectura de Copernicus agotaba los 512 MB del contenedor.
// Estas pruebas usan el lector real (server/copernicus/extract.py) con datos sintéticos guardados en Zarr con el MISMO
// troceado que Copernicus (un instante por trozo / 16×16 celdas por trozo) y leídos de forma perezosa como los reales.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { copernicusProvider } from '../server/data/providers/copernicus.js';

const cat = JSON.parse(fs.readFileSync(new URL('../data/catalog.json', import.meta.url))).places;
const beaches = JSON.parse(fs.readFileSync(new URL('../data/beaches.json', import.meta.url))).places;
const grid = [...cat.map((p) => ({ lat: p.qLat ?? p.lat, lon: p.qLon ?? p.lon })),
  ...[...new Set(beaches.map((p) => `${Math.round(p.lat * 10) / 10},${Math.round(p.lon * 10) / 10}`))].map((k) => { const [lat, lon] = k.split(',').map(Number); return { lat, lon }; })].slice(0, 614);

test('malla costera completa (614 puntos) en UNA lectura «por mapas» con la memoria acotada', { timeout: 240000 }, async () => {
  const runs = [];
  const p = copernicusProvider({ fake: true, onStats: (s) => runs.push(s) });
  await p.fetch('marine', grid.slice(0, 20)); // crea los datos sintéticos (no cuenta para la medida)
  runs.length = 0;
  const res = await p.fetch('marine', grid);
  assert.equal(res.length, 614);
  assert.ok(res.filter((r) => r.hasData).length >= 600, 'casi todos los puntos con datos');
  assert.ok(res.every((r) => r.searchedSea), 'cada punto ya trae su celda de mar: no hacen falta búsquedas extra');
  const s = runs[0];
  assert.equal(s.mode, 'maps');
  assert.ok(s.peakMB < 300, `pico de memoria del lector: ${s.peakMB} MB (límite en Render: 512 MB para todo)`);
  const r = res.find((x) => x.hasData).series.find((x) => x.waveHeight != null && x.sst != null);
  for (const k of ['waveHeight', 'waveDir', 'wavePeriod', 'swellHeight', 'sst', 'curVel', 'curDir', 'seaLevel']) assert.equal(typeof r[k], 'number', k);
});

test('zona nueva (pocos puntos): lectura «por series» con pocas lecturas', { timeout: 120000 }, async () => {
  const runs = [];
  const res = await copernicusProvider({ fake: true, onStats: (s) => runs.push(s) }).fetch('marine', [{ lat: 43.4, lon: -8.4 }]);
  assert.ok(res[0].hasData);
  assert.equal(runs[0].mode, 'series');
  assert.ok(runs[0].reads <= 20, `lecturas: ${runs[0].reads}`);
});

test('si el lector supera su límite de memoria, se corta SOLO él (el servidor sigue) y el error queda clasificado', { timeout: 120000 }, async () => {
  const before = process.memoryUsage().rss;
  await assert.rejects(copernicusProvider({ fake: true, maxMB: 40 }).fetch('marine', [{ lat: 43.4, lon: -8.4 }]),
    (e) => e.kind === 'server' && /memoria/.test(e.message));
  assert.ok(process.memoryUsage().rss - before < 50e6, 'el proceso de Node no se ve afectado');
});

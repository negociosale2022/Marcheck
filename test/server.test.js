// Servidor en modo producción contra el simulador local de proveedores: rutas, SEO, 404, seguridad y actualización automática.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const MOCK = 9931, PORT = 8931;
let mock, srv;
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-'));
for (const f of ['catalog.json', 'beaches.json', 'localities.json']) fs.copyFileSync(path.join(root, 'data', f), path.join(data, f));

test.before(async () => {
  mock = spawn('node', [path.join(root, 'test/mock/upstream.mjs')], { env: { ...process.env, MOCK_PORT: String(MOCK), MOCK_METNO_EXPIRES_S: '2' }, stdio: 'ignore' });
  await wait(400);
  srv = spawn('node', [path.join(root, 'server/index.js')], { env: { ...process.env, NODE_ENV: 'production', PORT: String(PORT), DATA_DIR: data, SITE_URL: 'https://marcheck.example',
    MARCHECK_TEST: '1', METNO_PER_SECOND: '200', UPDATE_EVERY_MIN: '0.5', COPERNICUS_FAKE: '1', COPERNICUS_FAKE_URL: `http://localhost:${MOCK}`, METNO_URL: `http://localhost:${MOCK}/metno/complete`, NOAA_URL: `http://localhost:${MOCK}/noaa`,
    AEMET_RSS_URL: `http://localhost:${MOCK}/avisos.xml`, CONTACT_EMAIL: 'pruebas@example.com', SCHEDULER_TICK_MS: '1000',
    WEATHER_REFRESH_MIN: '0.05', MARINE_REFRESH_MIN: '0.05', WARNINGS_REFRESH_MIN: '0.05', MARCHECK_DEMO: '' }, stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { const s = await (await fetch(`http://localhost:${PORT}/api/status`)).json(); if (s.sources.weather.lastOk && s.sources.marine.lastOk) break; } catch {} await wait(250); }
});
test.after(() => { srv?.kill(); mock?.kill(); });
const get = (p, h = {}) => fetch(`http://localhost:${PORT}${p}`, { headers: h });

test('datos reales (no demostración) y catálogo completo', async () => {
  const s = await (await get('/api/status')).json();
  assert.equal(s.demo, false);
  const j = await (await get('/api/search?q=punta%20jandia')).json();
  assert.equal(j.localities[0].name, 'Punta Jandía');
  const c = await (await get('/api/search?q=cofete')).json();
  assert.equal(c.results[0].muni, 'Pájara');
  const b = await (await get('/api/beach/' + encodeURIComponent(c.results[0].id))).json();
  assert.ok(b.now && typeof b.now.waveHeight === 'number' && typeof b.now.wind === 'number', 'la ficha tiene datos');
});
test('rutas inexistentes: 404 (no la portada)', async () => {
  assert.equal((await get('/no-existe.js')).status, 404);
  assert.equal((await get('/carpeta/inventada')).status, 404);
  const a = await get('/api/no-existe'); assert.equal(a.status, 404); assert.match(a.headers.get('content-type'), /json/);
  assert.equal((await get('/favicon.ico')).status, 200);
});
test('SEO: robots.txt, sitemap.xml y etiquetas con la dirección pública', async () => {
  const r = await (await get('/robots.txt')).text();
  assert.match(r, /Sitemap: https:\/\/marcheck\.example\/sitemap\.xml/);
  const sm = await get('/sitemap.xml'); assert.match(sm.headers.get('content-type'), /xml/);
  assert.match(await sm.text(), /<loc>https:\/\/marcheck\.example\/<\/loc>/);
  const html = await (await get('/')).text();
  assert.match(html, /<link rel="canonical" href="https:\/\/marcheck\.example\/">/);
  assert.match(html, /og:image" content="https:\/\/marcheck\.example\/og-image\.jpg/);
  assert.doesNotMatch(html, /__SITE_URL__/);
  assert.equal((await get('/og-image.jpg')).status, 200);
});
test('cabeceras de seguridad y compresión; el navegador no puede llamar a los proveedores', async () => {
  const r = await get('/', { 'Accept-Encoding': 'gzip' });
  assert.doesNotMatch(r.headers.get('content-security-policy'), /open-meteo|met\.no|stormglass|aemet|copernicus|erddap|noaa/);
  assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(r.headers.get('strict-transport-security'), 'max-age=31536000');
  assert.equal((await get('/api/places', { 'Accept-Encoding': 'gzip' })).headers.get('content-encoding'), 'gzip');
  assert.equal((await fetch(`http://localhost:${PORT}/api/places`, { method: 'POST' })).status, 405);
});
test('actualización solo a las horas programadas: nada entre medias y todo al llegar la hora', { timeout: 90000 }, async () => {
  // En las pruebas, las «horas» son cada 30 s (UPDATE_EVERY_MIN=0.5); en la web pública, 00:00 y 12:00.
  const st = async () => (await fetch(`http://localhost:${PORT}/api/status`)).json();
  const calls = async () => (await fetch(`http://localhost:${MOCK}/calls`)).json();
  const n = (o, k) => o[k] || 0;
  let s = await st();
  // esperar a que termine la ronda en curso y quede tiempo hasta la siguiente
  while (s.schedule.nextSlot - s.serverTime < 18000 || s.data.cache.inflight > 0) { await wait(1000); s = await st(); }
  const a = await calls();
  // usuarios leyendo entre dos horas: no generan consultas
  for (let i = 0; i < 20; i++) await fetch(`http://localhost:${PORT}/api/places`);
  await wait(Math.max(0, s.schedule.nextSlot - Date.now() - 3000));
  const b = await calls();
  assert.equal(n(b, 'metno'), n(a, 'metno'), 'tiempo: ninguna consulta entre dos horas programadas');
  assert.equal(n(b, 'cmems-ibi'), n(a, 'cmems-ibi'), 'mar: ninguna consulta entre dos horas programadas');
  await wait(15000); // llega la hora: ronda completa
  const c = await calls();
  assert.ok(n(c, 'metno') >= n(b, 'metno') + 500, `tiempo renovado al llegar la hora: ${n(b, 'metno')} → ${n(c, 'metno')}`);
  assert.ok(n(c, 'cmems-ibi') > n(b, 'cmems-ibi'), `mar renovado al llegar la hora: ${n(b, 'cmems-ibi')} → ${n(c, 'cmems-ibi')}`);
  s = await st();
  assert.ok(s.schedule.runs.length >= 2 && s.schedule.runs.every((r) => r.failed === 0), JSON.stringify(s.schedule.runs[0]));
});

test('el modo demostración no puede arrancar en producción', async () => {
  const p = spawn('node', [path.join(root, 'server/index.js')], { env: { ...process.env, NODE_ENV: 'production', MARCHECK_DEMO: '1', PORT: '8932', DATA_DIR: data } });
  const code = await new Promise((r) => p.on('exit', r));
  assert.equal(code, 1);
});

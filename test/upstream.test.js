// Fallos de proveedores contra el simulador: 429 con Retry-After, caídas 5xx, tiempos de espera, proveedores
// alternativos (Copernicus IBI → Copernicus global → NOAA; MET Norway → AEMET), copias antiguas con su antigüedad real,
// ninguna petición duplicada y ninguna clave expuesta. Sin Open-Meteo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Gateway } from '../server/data/gateway.js';
import { metnoProvider } from '../server/data/providers/metno.js';
import { aemetProvider } from '../server/data/providers/aemet.js';

const root = new URL('..', import.meta.url).pathname;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const MOCK = 9941, PORT = 8941;
const M = `http://localhost:${MOCK}`;
let mock, srv; const logs = [];
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-'));
for (const f of ['catalog.json', 'beaches.json', 'localities.json']) fs.copyFileSync(path.join(root, 'data', f), path.join(data, f));
const getR = (p, ip = '10.0.0.1') => fetch(`http://localhost:${PORT}${p}`, { headers: { 'X-Forwarded-For': ip } });
const get = (p, ip) => getR(p, ip).then((r) => r.json());
const calls = (detail) => fetch(`${M}/calls${detail ? '?detail' : ''}`).then((r) => r.json());
const mode = (p, set) => fetch(`${M}/mode?p=${p}&set=${set}`);
const KEYS = { COPERNICUS_PASSWORD: 'cm-secreta-123', STORMGLASS_API_KEY: 'sg-secreta-456', AEMET_API_KEY: 'aemet-secreta-789' };

test.before(async () => {
  mock = spawn('node', [path.join(root, 'test/mock/upstream.mjs')], { env: { ...process.env, MOCK_PORT: String(MOCK) }, stdio: 'ignore' });
  await wait(400);
  srv = spawn('node', [path.join(root, 'server/index.js')], { env: { ...process.env, NODE_ENV: 'production', TRUST_PROXY_HOPS: '1', PORT: String(PORT), DATA_DIR: data, CONTACT_EMAIL: 'pruebas@example.com', ...KEYS,
    MARCHECK_TEST: '1', COPERNICUS_FAKE: '1', COPERNICUS_FAKE_URL: M, COPERNICUS_USERNAME: 'usuario-prueba', COPERNICUS_TIMEOUT_MS: '4000',
    METNO_URL: `${M}/metno/complete`, AEMET_URL: `${M}/aemet`, STORMGLASS_URL: `${M}/sg/v2/weather/point`, NOAA_URL: `${M}/noaa`, AEMET_RSS_URL: `${M}/avisos.xml`,
    MARINE_PROVIDERS: 'copernicus,copernicus-global,noaa', SCHEDULER_TICK_MS: '1000', METNO_PER_SECOND: '15', MARCHECK_DEMO: '' } });
  srv.stdout.on('data', (d) => logs.push(String(d))); srv.stderr.on('data', (d) => logs.push(String(d)));
  // espera a que la malla costera (614 ubicaciones) esté completa y el servidor quede en reposo
  let lastM = -1, still = 0;
  for (let i = 0; i < 240; i++) {
    try { const s = await get('/api/status'); const m = s.data.cache.marine.stored; if (s.data.cache.weather.stored >= s.grid.fixedLocations && m === lastM && s.data.cache.inflight === 0 && ++still >= 6) break; if (m !== lastM) still = 0; lastM = m; } catch {}
    await wait(250);
  }
});
test.after(() => { srv?.kill(); mock?.kill(); });

test('arranque: la malla costera se completa sola; ninguna ubicación pedida dos veces al proveedor de tiempo', async () => {
  const s = await get('/api/status');
  assert.ok(s.data.cache.weather.withData >= 600, `tiempo: ${s.data.cache.weather.withData}`);
  assert.ok(s.data.cache.marine.withData >= 550, `mar: ${s.data.cache.marine.withData}`);
  assert.deepEqual(s.data.chains, { weather: ['metno', 'aemet'], marine: ['copernicus', 'copernicus-global', 'noaa'] });
  // sin duplicados (solo un reintento controlado si una petición se cortó por tiempo)
  const errs = s.data.providers.metno.stats.errors + (s.data.providers.metno.stats.retries || 0);
  const c = await calls(true);
  const dup = Object.entries(c.perLoc || {}).filter(([, n]) => n > 1);
  assert.ok(c.perLocMax <= 1 + errs, `máximo por ubicación con ${errs} errores o reintentos: ${JSON.stringify(dup.slice(0, 5))}`);
  assert.ok(s.data.providers.copernicus.stats.requests <= 15, `procesos de Copernicus: ${s.data.providers.copernicus.stats.requests}`);
});

test('los cuatro modos tienen sus datos (catálogo servido desde la caché, sin consultas nuevas); la lluvia sin dato sale vacía', async () => {
  const before = (await get('/api/status')).data.requests;
  for (const q of ['cofete', 'la concha', 'mundaka', 'zarautz', 'riazor']) {
    const id = (await get(`/api/search?q=${encodeURIComponent(q)}`)).results[0].id;
    const b = await get('/api/beach/' + encodeURIComponent(id));
    const n = b.now;
    assert.ok(n, `${q}: hay datos`);
    // PLAYA: agua, viento, olas · SURF: altura, dirección, periodo, viento · PESCA: viento, olas, mareas · BUCEO: corrientes, olas, agua
    for (const k of ['sst', 'wind', 'gust', 'windDir', 'waveHeight', 'waveDir', 'wavePeriod', 'seaLevel', 'curVel', 'curDir', 'airTemp']) assert.equal(typeof n[k], 'number', `${q}: ${k}`);
    assert.equal(n.precipProb ?? null, null, 'MET Norway no da probabilidad de lluvia en España: «Sin datos», no inventada');
    assert.equal(b.freshness.marine.providerId, 'copernicus');
    assert.equal(b.freshness.weather.providerId, 'metno');
  }
  const after = (await get('/api/status')).data.requests;
  assert.equal(after.misses, before.misses, 'abrir playas del catálogo no genera consultas a proveedores');
});

test('Copernicus IBI caído (503) → Copernicus global; sin marea (no se inventa)', async () => {
  await mode('cmems-ibi', '503');
  const r = await get('/api/point?lat=38.55&lon=0.95');
  assert.ok(r.now, 'hay datos');
  assert.equal(r.freshness.marine.providerId, 'copernicus-global');
  assert.equal(r.now.seaLevel ?? null, null);
  assert.equal(typeof r.now.waveHeight, 'number');
  await mode('cmems-ibi', 'clear');
});

test('Copernicus entero caído → NOAA (solo oleaje; agua, corrientes y mareas «Sin datos»)', async () => {
  await mode('cmems', '503');
  const r = await get('/api/point?lat=39.85&lon=1.65');
  assert.ok(r.now);
  assert.equal(r.freshness.marine.providerId, 'noaa');
  assert.equal(typeof r.now.waveHeight, 'number');
  for (const k of ['sst', 'curVel', 'seaLevel']) assert.equal(r.now[k] ?? null, null, k);
  assert.ok(r.grid.marine.km <= 35, 'distancia al punto del modelo indicada');
  const st = await get('/api/status');
  assert.ok((st.data.providers.copernicus.stats.byError.server || 0) >= 1, 'el fallo queda registrado');
  await mode('cmems', 'ok');
});

test('MET Norway responde 429 → AEMET (con su probabilidad de lluvia); MET no vuelve a recibir peticiones', async () => {
  await mode('metno', 'limit');
  const gw = new Gateway({ providers: [metnoProvider({ userAgent: 'MARCHECK pruebas (t@e.com)', url: `${M}/metno/complete` }), aemetProvider({ apiKey: 'k', userAgent: 'MARCHECK pruebas', base: `${M}/aemet` })],
    chains: { weather: ['metno', 'aemet'], marine: [] }, ttlMin: { weather: 60, marine: 180 }, dataDir: null, log: () => {} });
  const before = (await calls()).metno || 0;
  const a = await gw.get('weather', { lat: 28.07, lon: -14.36, muniCode: '35015', tz: 'Atlantic/Canary' });
  const b = await gw.get('weather', { lat: 28.2, lon: -14.2, muniCode: '35015', tz: 'Atlantic/Canary' });
  assert.equal(a.provider, 'aemet'); assert.equal(b.provider, 'aemet');
  assert.ok(a.series.some((s) => typeof s.precipProb === 'number'));
  assert.equal(((await calls()).metno || 0) - before, 1, 'tras el 429 no se insiste');
  await mode('metno', 'ok');
});

test('todos los proveedores caídos: «Sin datos» explicado, nada inventado; el catálogo sigue con su última copia', async () => {
  for (const p of ['cmems', 'noaa', 'metno', 'aemet']) await mode(p, '503');
  const r = await getR('/api/point?lat=37.15&lon=-1.25');
  const j = await r.json();
  assert.equal(r.status, 503);
  assert.equal(j.unavailable, true);
  assert.match(j.reason, /Ningún proveedor/);
  assert.ok(!j.now && !j.hours);
  const before = await calls();
  await get('/api/point?lat=37.15&lon=-1.25', '10.0.0.2');
  const after = await calls();
  assert.equal((after.noaa || 0) - (before.noaa || 0), 0, 'otra persona: no se vuelve a llamar enseguida');
  const id = (await get('/api/search?q=cofete')).results[0].id;
  const b = await get('/api/beach/' + encodeURIComponent(id));
  assert.ok(b.now && b.freshness.marine.fetchedAt < Date.now());
  for (const p of ['cmems', 'noaa', 'metno', 'aemet']) await mode(p, 'ok');
});

test('Copernicus no responde (tiempo de espera) → alternativo', async () => {
  await wait(1500);
  await mode('cmems-ibi', 'timeout');
  let r = await get('/api/point?lat=36.05&lon=-5.95');
  for (let i = 0; i < 20 && !r.now; i++) { await wait(1000); r = await get('/api/point?lat=36.05&lon=-5.95', `10.2.0.${i}`); }
  assert.ok(r.now, 'datos del alternativo');
  assert.notEqual(r.freshness.marine.providerId, 'copernicus');
  await mode('cmems-ibi', 'clear');
});

test('300 personas abren la misma zona nueva a la vez → una sola consulta por proveedor', async () => {
  await wait(1500);
  const st0 = (await get('/api/status')).data.providers;
  const rs = await Promise.all(Array.from({ length: 300 }, (_, i) => get('/api/point?lat=40.15&lon=2.45', `10.1.${i >> 8}.${i & 255}`)));
  assert.ok(rs.every((r) => r.now));
  const st1 = (await get('/api/status')).data.providers;
  const used = (id) => st1[id].stats.requests - st0[id].stats.requests;
  assert.ok(used('copernicus') + used('copernicus-global') + used('noaa') <= 1, 'mar: una consulta');
  assert.equal(used('metno'), 1, 'tiempo: una consulta');
});

test('abuso: límite por usuario', async () => {
  let blocked = 0;
  for (let i = 0; i < 70; i++) { const r = await getR('/api/beach/no-existe', '10.9.9.9'); if (r.status === 429) blocked++; }
  assert.ok(blocked >= 10, `peticiones frenadas: ${blocked}`);
});

test('las claves nunca llegan al navegador ni a los registros; ninguna referencia a Open-Meteo', async () => {
  const bodies = await Promise.all(['/api/status', '/api/places', '/', '/app.js', '/sw.js', '/datacore.js'].map((p) => getR(p).then((r) => r.text())));
  for (const k of Object.values(KEYS)) for (const b of bodies) assert.ok(!b.includes(k), 'clave expuesta');
  for (const k of Object.values(KEYS)) assert.ok(!logs.join('').includes(k), 'clave en los registros');
  for (const b of bodies) assert.doesNotMatch(b, /open-meteo/i);
});

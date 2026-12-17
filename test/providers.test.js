// Pruebas unitarias de la capa de datos: antifallos, cupos, lectura de cada proveedor y pasarela compartida.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ProviderError, parseRetryAfter, CircuitBreaker, Budget, withRetries, request } from '../server/data/resilience.js';
import { Gateway } from '../server/data/gateway.js';
import { parseMetno } from '../server/data/providers/metno.js';
import { parseAemetHourly } from '../server/data/providers/aemet.js';
import { parseStormglass } from '../server/data/providers/stormglass.js';
import { viewData } from '../public/datacore.js';
import { parseErddap } from '../server/data/providers/noaa.js';
import { copernicusProvider } from '../server/data/providers/copernicus.js';

test('Retry-After en segundos y como fecha HTTP', () => {
  assert.equal(parseRetryAfter('30'), 30000);
  const now = Date.parse('2026-12-17T10:00:00Z');
  assert.equal(parseRetryAfter('Thu, 17 Dec 2026 10:01:00 GMT', now), 60000);
  assert.equal(parseRetryAfter(''), null);
});

test('request() clasifica 429, 402, 500, 502, 503 y tiempo de espera', async () => {
  const fake = (status, headers = {}) => async () => new Response('x', { status, headers });
  const kinds = {};
  for (const s of [429, 402, 500, 502, 503, 404]) {
    try { await request('http://x', { fetchImpl: fake(s, s === 429 ? { 'Retry-After': '12' } : {}) }); } catch (e) { kinds[s] = [e.kind, e.retryAfterMs]; }
  }
  assert.deepEqual(kinds[429], ['rate-limit', 12000]);
  assert.equal(kinds[402][0], 'quota');
  for (const s of [500, 502, 503]) assert.equal(kinds[s][0], 'server');
  assert.equal(kinds[404][0], 'client');
  await assert.rejects(request('http://x', { timeoutMs: 50, fetchImpl: (u, o) => new Promise((_, rej) => { setTimeout(() => {}, 200); o.signal.addEventListener('abort', () => rej(Object.assign(new Error('t'), { name: 'TimeoutError' }))); }) }), (e) => e.kind === 'timeout');
});

test('reintentos solo para errores transitorios; nunca para 429', async () => {
  let n = 0;
  await assert.rejects(withRetries(async () => { n++; throw new ProviderError('rate-limit', '429'); }, { sleep: async () => {} }));
  assert.equal(n, 1);
  n = 0;
  const r = await withRetries(async () => { if (++n < 2) throw new ProviderError('server', '503'); return 'ok'; }, { sleep: async () => {} });
  assert.equal(r, 'ok'); assert.equal(n, 2);
});

test('circuit breaker: 429 abre respetando Retry-After; fallos 5xx repetidos lo abren; prueba única al reabrir', () => {
  let t = 0; const b = new CircuitBreaker('x', { now: () => t, baseCooldownMs: 1000 });
  b.failure(new ProviderError('rate-limit', '429', { retryAfterMs: 5000 }));
  assert.equal(b.canRequest(), false);
  t = 5001; assert.equal(b.canRequest(), true); assert.equal(b.canRequest(), false, 'solo una petición de prueba');
  b.success(); assert.equal(b.canRequest(), true);
  for (let i = 0; i < 3; i++) b.failure(new ProviderError('server', '503'));
  assert.equal(b.info().state, 'open');
  const q = new CircuitBreaker('q', { now: () => Date.parse('2026-12-17T20:00:00Z') });
  q.failure(new ProviderError('quota', '402'));
  assert.ok(q.openUntil >= Date.parse('2026-12-18T00:00:00Z'), 'cupo diario: en pausa hasta medianoche UTC');
});

test('cupos por minuto y día', () => {
  let t = 0; const b = new Budget({ perMinute: 2, perDay: 3 }, () => t);
  assert.ok(b.take()); assert.ok(b.take()); assert.equal(b.take(), false);
  t = 61000; assert.ok(b.take()); assert.equal(b.take(), false, 'el cupo diario manda');
});

test('MET Norway: m/s → km/h, sin inventar la probabilidad de lluvia', () => {
  const r = parseMetno({ geometry: { coordinates: [-14.5, 28.1, 0] }, properties: { timeseries: [{ time: '2026-12-17T10:00:00Z', data: { instant: { details: { air_temperature: 20, wind_speed: 5, wind_speed_of_gust: 10, wind_from_direction: 30 } }, next_1_hours: { details: { precipitation_amount: 0 } } } }] } });
  assert.equal(r.series[0].wind, 18); assert.equal(r.series[0].gust, 36);
  assert.equal(r.series[0].precipProb, null);
  assert.equal(r.gridLat, 28.1);
});

test('AEMET: horas locales (península y Canarias), viento, racha y lluvia por tramos', () => {
  const dia = [{ fecha: '2026-07-01T00:00:00', temperatura: [{ value: '24', periodo: '12' }], probPrecipitacion: [{ value: '30', periodo: '0814' }], vientoAndRachaMax: [{ direccion: ['NE'], velocidad: ['18'], periodo: '12' }, { value: '31', periodo: '12' }] }];
  const pen = parseAemetHourly([{ nombre: 'X', prediccion: { dia } }], 'Europe/Madrid');
  assert.equal(new Date(pen.series[0].t * 1000).toISOString(), '2026-07-01T10:00:00.000Z'); // 12:00 CEST
  assert.deepEqual([pen.series[0].wind, pen.series[0].gust, pen.series[0].windDir, pen.series[0].precipProb], [18, 31, 45, 30]);
  const can = parseAemetHourly([{ prediccion: { dia } }], 'Atlantic/Canary');
  assert.equal(new Date(can.series[0].t * 1000).toISOString(), '2026-07-01T11:00:00.000Z'); // 12:00 WEST
});

test('Stormglass: corriente m/s → km/h; sin nivel del mar (mareas sin datos, no inventadas)', () => {
  const r = parseStormglass({ hours: [{ time: '2026-12-17T10:00:00+00:00', waveHeight: { sg: 1.2 }, wavePeriod: { sg: 9 }, currentSpeed: { sg: 0.5 }, waterTemperature: { sg: 19 } }], meta: { lat: 28, lng: -14 } }, { lat: 28, lon: -14 });
  assert.equal(r.series[0].curVel, 1.8); assert.equal(r.series[0].seaLevel, null); assert.equal(r.series[0].swellHeight, null);
});

test('NOAA (ERDDAP): oleaje sí; agua, corrientes y mareas vacías; longitudes 0–360 → ±180', () => {
  const r = parseErddap({ table: { columnNames: ['time', 'depth', 'latitude', 'longitude', 'Thgt', 'Tper', 'Tdir'], rows: [['2026-12-17T12:00:00Z', 0, 43.5, 351.5, 1.4, 9.1, 300], ['2026-12-17T13:00:00Z', 0, 43.5, 351.5, null, null, null]] } }, { la: 43.5, lo: 351.5 });
  assert.equal(r.gridLon, -8.5); assert.equal(r.series[0].waveHeight, 1.4); assert.equal(r.series[1].waveHeight, null);
  assert.equal(r.series[0].sst, null); assert.equal(r.series[0].seaLevel, null); assert.equal(r.maxKm, 35);
});

test('Copernicus (extractor real con datos sintéticos): celda de mar más cercana, unidades y marea solo con IBI', async () => {
  const pts = [{ lat: 43.4, lon: -8.4 }, { lat: 28.1, lon: -14.45 }];
  const ibi = await copernicusProvider({ fake: true }).fetch('marine', pts);
  assert.equal(ibi.length, 2);
  const s = ibi[0].series.find((x) => x.waveHeight != null && x.sst != null);
  assert.ok(s && typeof s.curVel === 'number' && typeof s.curDir === 'number' && typeof s.seaLevel === 'number');
  assert.ok(Math.abs(s.curVel - Math.hypot(0.2, 0.1) * 3.6) < 0.01, 'corriente en km/h');
  assert.ok(ibi[0].series.every((x) => x.t % 3600 === 0), 'medias horarias alineadas con la hora');
  const glo = await copernicusProvider({ fake: true, region: 'global' }).fetch('marine', pts);
  assert.ok(glo[0].series.every((x) => x.seaLevel === null), 'el modelo global no incluye marea: no se usa para mareas');
  assert.ok(glo[0].series.some((x) => x.waveHeight != null));
});

// ---------- pasarela con proveedores falsos ----------
function fakeProvider(id, { kinds = ['weather'], batchMax = 50, fail = null, delay = 5 } = {}) {
  const p = { id, label: id, kinds, batchMax, budget: new Budget({}), rate: { perSecond: 1000, concurrency: 10 }, supports: () => true, cost: (k, pts) => pts.length, calls: 0, points: 0, fail };
  p.fetch = async (kind, pts) => {
    p.calls++; p.points += pts.length;
    await new Promise((r) => setTimeout(r, delay));
    if (p.fail) throw p.fail;
    const t = Math.floor(Date.now() / 3600e3) * 3600;
    return pts.map((x) => ({ gridLat: x.lat, gridLon: x.lon, hasData: true, series: [{ t, wind: 10, airTemp: 20, precipProb: 5 }] }));
  };
  return p;
}
const mkGw = (provs, now) => new Gateway({ providers: provs, chains: { weather: provs.map((p) => p.id), marine: [] }, ttlMin: { weather: 60, marine: 180 }, dataDir: null, log: () => {}, now });

test('500 usuarios piden la misma playa a la vez → UNA consulta al proveedor', async () => {
  const a = fakeProvider('a'); const gw = mkGw([a]);
  const res = await Promise.all(Array.from({ length: 500 }, () => gw.get('weather', { lat: 28.1, lon: -14.3 })));
  assert.equal(a.calls, 1); assert.equal(a.points, 1);
  assert.ok(res.every((r) => r.hasData));
});

test('peticiones simultáneas de 120 zonas distintas → se agrupan en lotes de 50', async () => {
  const a = fakeProvider('a'); const gw = mkGw([a]);
  await Promise.all(Array.from({ length: 120 }, (_, i) => gw.get('weather', { lat: 36 + i * 0.1, lon: -5 })));
  assert.equal(a.calls, 3); assert.equal(a.points, 120);
});

test('proveedor caído (503) → proveedor alternativo; con 429 deja de llamarle', async () => {
  const a = fakeProvider('a', { fail: new ProviderError('rate-limit', '429', { status: 429, retryAfterMs: 60000 }) });
  const b = fakeProvider('b');
  const gw = mkGw([a, b]);
  const r1 = await gw.get('weather', { lat: 1, lon: 1 });
  assert.equal(r1.provider, 'b');
  await gw.get('weather', { lat: 2, lon: 2 }); await gw.get('weather', { lat: 3, lon: 3 });
  assert.equal(a.calls, 1, 'tras el 429 no se vuelve a llamar hasta que pase Retry-After');
  assert.equal(b.calls, 3);
});

test('si ningún proveedor responde: se sirve la última copia con su antigüedad, sin rejuvenecerla', async () => {
  let t = Date.now(); const a = fakeProvider('a'); const gw = mkGw([a], () => t);
  const first = await gw.get('weather', { lat: 5, lon: 5 });
  const at = first.fetchedAt;
  a.fail = new ProviderError('server', '503', { status: 503 });
  t += 2 * 3600e3; // caducada
  const r = await gw.get('weather', { lat: 5, lon: 5 });
  assert.equal(r.fetchedAt, at, 'devuelve la copia antigua con su hora real');
  await new Promise((res) => setTimeout(res, 2000)); // refresco en segundo plano (falla)
  const again = gw.peek('weather', { lat: 5, lon: 5 });
  assert.equal(again.fetchedAt, at); assert.match(again.lastError, /503/);
  const none = await gw.get('weather', { lat: 9, lon: 9 });
  assert.equal(none.missing, true, 'sin copia previa: no hay datos (no se inventan)');
});

test('viewData no muestra «ahora» con una serie que no cubre la hora actual', () => {
  const v = viewData({ lat: 1, lon: 1 }, null, { hasData: true, gridLat: 1, gridLon: 1, series: [{ t: Math.floor(Date.now() / 1000) - 6 * 3600, wind: 5 }] });
  assert.equal(v.now, null);
});

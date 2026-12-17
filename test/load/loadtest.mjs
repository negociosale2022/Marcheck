// Prueba de carga: miles de usuarios simulados (cada uno con su IP) usando MARCHECK a la vez contra el simulador de proveedores.
// Uso: node test/load/loadtest.mjs [usuarios=2000] [concurrencia=200] [escenario=ok|copernicus-caido|metno-429|todo-caido]
// CPU_SHARE=0.1 o 0.5 limita la CPU del servidor (pausándolo a intervalos, como «cpulimit») para imitar los planes
// Free (0,1 CPU) y Starter (0,5 CPU) de Render. Es una aproximación: la velocidad de cada núcleo de Render puede ser otra.
// Mide: tiempos de respuesta (p50/p95/p99), errores, peticiones a proveedores frente a peticiones de usuarios y CPU del servidor.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const USERS = Number(process.argv[2] || 2000), CONC = Number(process.argv[3] || 200), SCEN = process.argv[4] || 'ok';
const root = new URL('../..', import.meta.url).pathname;
const TARGET = (process.env.TARGET || '').replace(/\/+$/, ''); // web real (p. ej. https://marcheck.onrender.com): no arranca nada local
const MOCK = 9971, PORT = 8971, M = `http://localhost:${MOCK}`, S = TARGET || `http://localhost:${PORT}`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-load-'));
for (const f of ['catalog.json', 'beaches.json', 'localities.json']) fs.copyFileSync(path.join(root, 'data', f), path.join(data, f));
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'data/beaches.json'), 'utf8')).places.map((p) => p.id)
  .concat(JSON.parse(fs.readFileSync(path.join(root, 'data/catalog.json'), 'utf8')).places.map((p) => p.id));
const queries = ['cofete', 'la concha', 'zarautz', 'riazor', 'tarifa', 'benidorm', 'jandia', 'sitges', 'mundaka', 'malvarrosa', 'las canteras', 'somo'];

const mock = TARGET ? { kill() {} } : spawn('node', [path.join(root, 'test/mock/upstream.mjs')], { env: { ...process.env, MOCK_PORT: String(MOCK), MOCK_LATENCY_MS: '150' }, stdio: 'ignore' });
if (!TARGET) await wait(400);
const srv = TARGET ? { pid: 0, kill() {}, stdout: { on() {} }, stderr: { on() {} } } : spawn('node', [path.join(root, 'server/index.js')], { env: { ...process.env, NODE_ENV: 'production', TRUST_PROXY_HOPS: '1', PORT: String(PORT), DATA_DIR: data, CONTACT_EMAIL: 'carga@example.com',
  MARCHECK_TEST: '1', COPERNICUS_FAKE: '1', COPERNICUS_FAKE_URL: M, COPERNICUS_USERNAME: 'u', AEMET_API_KEY: 'a', METNO_PER_SECOND: '15', NOAA_URL: `${M}/noaa`,
  METNO_URL: `${M}/metno/complete`, AEMET_URL: `${M}/aemet`, STORMGLASS_URL: `${M}/sg/v2/weather/point`, AEMET_RSS_URL: `${M}/avisos.xml`, SCHEDULER_TICK_MS: '1000', MARCHECK_DEMO: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; srv.stdout.on('data', (d) => (log += d)); srv.stderr.on('data', (d) => (log += d));
if (!TARGET) {
// Espera a que la malla costera esté completa (todas las ubicaciones fijas con tiempo y mar, o mar resuelto como tierra)
let lastM = -1, still = 0;
for (let i = 0; i < 600; i++) { try { const s = await (await fetch(`${S}/api/status`)).json(); const m = s.data.cache.marine.stored; if (s.data.cache.weather.stored >= s.grid.fixedLocations && m === lastM && ++still >= 8) break; if (m !== lastM) still = 0; lastM = m; } catch {} await wait(250); }
}
const pre = await (await fetch(`${S}/api/status`)).json();
const mfetch = (u, o) => (TARGET ? Promise.resolve({ json: async () => ({}) }) : fetch(u, o));

if (SCEN === 'copernicus-caido') await mfetch(`${M}/mode?p=cmems&set=503`);
if (SCEN === 'metno-429') await mfetch(`${M}/mode?p=metno&set=limit`);
if (SCEN === 'todo-caido') for (const p of ['cmems', 'noaa', 'sg', 'metno', 'aemet']) await mfetch(`${M}/mode?p=${p}&set=503`);
await mfetch(`${M}/reset`);

const SHARE = Number(process.env.CPU_SHARE || 1);
let throttle = null;
if (SHARE < 1 && !TARGET) { const period = 100, run = period * SHARE; throttle = setInterval(() => { process.kill(srv.pid, 'SIGCONT'); setTimeout(() => { try { process.kill(srv.pid, 'SIGSTOP'); } catch {} }, run); }, period); }
const cpu0 = cpuTicks(srv.pid);
const lat = []; let errors = 0, req = 0, s429 = 0, s503 = 0, s404 = 0, dyn = 0; const byEp = {};
const t0 = Date.now();
async function call(p, ip) {
  const a = performance.now(); req++;
  try {
    const r = await fetch(S + p, { headers: { 'X-Forwarded-For': ip, 'Accept-Encoding': 'gzip' } });
    await r.arrayBuffer();
    const ep = p.split('?')[0].split('/').slice(0, 3).join('/');
    (byEp[ep] ||= {})[r.status] = (byEp[ep][r.status] || 0) + 1;
    if (r.status === 429) s429++; else if (r.status === 503) s503++; else if (r.status === 404) s404++; else if (r.status >= 400) errors++;
  } catch { errors++; }
  lat.push(performance.now() - a);
}
// Recorrido típico de un usuario: portada, listado, búsqueda, 2-3 fichas (cambiando de modo no hay petición nueva),
// y 1 de cada 10 consulta una zona fuera del catálogo.
async function user(i) {
  const ip = `100.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}`;
  await call('/', ip); await call('/api/places', ip);
  await call('/api/search?q=' + encodeURIComponent(queries[i % queries.length]), ip);
  for (let k = 0; k < 2 + (i % 2); k++) await call('/api/beach/' + encodeURIComponent(catalog[(i * 7919 + k * 104729) % catalog.length]), ip);
  if (i % 10 === 0) { dyn++; const la = 36 + ((i * 37) % 70) / 10, lo = -9 + ((i * 53) % 120) / 10; await call(`/api/point?lat=${la.toFixed(2)}&lon=${lo.toFixed(2)}`, ip); }
}
let next = 0;
await Promise.all(Array.from({ length: CONC }, async () => { while (next < USERS) await user(next++); }));
if (throttle) { clearInterval(throttle); await wait(150); process.kill(srv.pid, 'SIGCONT'); }
const secs = (Date.now() - t0) / 1000;
const cpu1 = cpuTicks(srv.pid);
const rssMB = (() => { try { return Math.round(Number(/VmHWM:\s+(\d+)/.exec(fs.readFileSync(`/proc/${srv.pid}/status`, 'utf8'))[1]) / 1024); } catch { return null; } })();
const post = await (await fetch(`${S}/api/status`)).json();
const calls = await (await mfetch(`${M}/calls`)).json();
srv.kill(); mock.kill();

lat.sort((a, b) => a - b);
const q = (p) => lat[Math.min(lat.length - 1, Math.floor(p * lat.length))].toFixed(0);
const userCalls = { hits: post.data.requests.hits - pre.data.requests.hits, stale: post.data.requests.staleServed - pre.data.requests.staleServed, misses: post.data.requests.misses - pre.data.requests.misses, coalesced: post.data.requests.coalesced - pre.data.requests.coalesced };
const upstream = Object.entries(calls).filter(([k]) => ['cmems-ibi', 'cmems-glo', 'noaa', 'sg', 'metno', 'aemet'].includes(k));
const cpuSec = (cpu1 - cpu0) / 100;
const out = {
  escenario: SCEN, cpu: SHARE, usuarios: USERS, concurrencia: CONC, peticiones: req, segundos: +secs.toFixed(1), peticionesPorSegundo: +(req / secs).toFixed(0),
  ms: { p50: +q(0.5), p95: +q(0.95), p99: +q(0.99), max: +lat[lat.length - 1].toFixed(0) },
  errores: errors, respuestas429: s429, respuestas503: s503, respuestas404: s404, porRuta: byEp, zonasNuevasPedidas: dyn,
  cacheServidor: userCalls, peticionesAProveedores: Object.fromEntries(upstream), maxPeticionesPorUbicacion: calls.perLocMax,
  memoriaMaxMB: rssMB, cpuServidorSegundos: +cpuSec.toFixed(1), cpuMsPorPeticion: +((cpuSec * 1000) / req).toFixed(2),
  erroresEnLog: (log.match(/ERROR/g) || []).length, lineasLog: log.split('\n').length,
};
console.log(JSON.stringify(out, null, 2));
function cpuTicks(pid) { try { const f = fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' '); return Number(f[11]) + Number(f[12]); } catch { return 0; } }

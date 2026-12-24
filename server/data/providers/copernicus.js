// Proveedor COPERNICUS MARINE (servicio marino de la Unión Europea) — fuente marina principal.
// Gratuito con registro (usuario y contraseña) y con uso comercial permitido citando la fuente.
// Modelos IBI (Iberia-Vizcaya-Irlanda, 1/36°, oleaje y física con marea) o GLOBAL (1/12°, alternativa).
// La lectura la hace server/copernicus/extract.py (Copernicus Marine Toolbox), en un proceso aparte que termina al
// acabar: así su memoria se libera. Un solo proceso a la vez y muchos puntos por proceso.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ProviderError, Budget } from '../resilience.js';

import fs from 'node:fs';
const rssMB = (pid) => { try { return Number(/VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${pid}/status`, 'utf8'))[1]) / 1024; } catch { return 0; } };
const SCRIPT = fileURLToPath(new URL('../../copernicus/extract.py', import.meta.url));
const IBI = { minLat: 26.2, maxLat: 56, minLon: -19, maxLon: 5 };

export function copernicusProvider({ region = 'ibi', username, password, python = 'python3', timeoutMs = 10 * 60000, fake = false, fakeUrl = '', maxMB = 330, onStats = () => {} }) {
  return {
    id: region === 'ibi' ? 'copernicus' : 'copernicus-global',
    label: region === 'ibi' ? 'Copernicus Marine (modelo IBI)' : 'Copernicus Marine (modelo global)',
    kinds: ['marine'],
    // IBI: toda la malla costera en UNA lectura «por mapas» (cada mapa sirve para todos los puntos).
    // Global: solo pocos puntos (lectura «por series») y solo para usuarios que esperan.
    batchMax: region === 'ibi' ? 800 : 12,
    backgroundShare: region === 'ibi' ? null : 0,
    budget: new Budget({ perHour: 60 }),
    rate: { perSecond: 1, concurrency: 1 }, // un solo proceso de lectura a la vez (memoria)
    maxKm: 15,
    supports: (kind, p) => region !== 'ibi' || (p.lat >= IBI.minLat && p.lat <= IBI.maxLat && p.lon >= IBI.minLon && p.lon <= IBI.maxLon),
    cost: () => 1,
    fetch: (kind, pts) => runExtract({ region, pts, username, password, python, timeoutMs, fake, fakeUrl, maxMB, onStats }),
  };
}

export function runExtract({ region, pts, username, password, python = 'python3', timeoutMs = 10 * 60000, fake, fakeUrl, maxMB = 330, onStats = () => {} }) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, COPERNICUSMARINE_SERVICE_USERNAME: username || '', COPERNICUSMARINE_SERVICE_PASSWORD: password || '', COPERNICUSMARINE_DISABLE_SSL_CONTEXT: '' };
    if (fake) { env.COPERNICUS_FAKE = '1'; env.COPERNICUS_FAKE_URL = fakeUrl; } else delete env.COPERNICUS_FAKE;
    const child = spawn('nice', ['-n', '10', python, SCRIPT], { env, stdio: ['pipe', 'pipe', 'pipe'] });
    const chunks = []; let err = '', done = false, peakMB = 0;
    const timer = setTimeout(() => { if (!done) { done = true; clearInterval(guard); child.kill('SIGKILL'); reject(new ProviderError('timeout', `Copernicus: sin respuesta en ${Math.round(timeoutMs / 60000)} min`)); } }, timeoutMs);
    // Vigilante de memoria: si el proceso de lectura pasa del límite, se corta ÉL (no todo el servidor)
    const guard = setInterval(() => {
      const mb = rssMB(child.pid); peakMB = Math.max(peakMB, mb);
      if (mb > maxMB && !done) { done = true; clearTimeout(timer); clearInterval(guard); child.kill('SIGKILL'); reject(new ProviderError('server', `Copernicus: lectura cortada por memoria (${Math.round(mb)} MB > ${maxMB} MB)`)); }
    }, 500);
    guard.unref?.();
    child.stdout.on('data', (d) => chunks.push(d));
    child.stderr.on('data', (d) => { if (err.length < 4000) err += d; });
    child.on('error', (e) => { if (done) return; done = true; clearTimeout(timer); clearInterval(guard); reject(new ProviderError('client', `Copernicus: no se puede ejecutar Python (${e.code || e.message})`)); });
    child.on('close', () => {
      clearInterval(guard);
      if (done) return; done = true; clearTimeout(timer);
      let j;
      try { j = JSON.parse(Buffer.concat(chunks).toString('utf8').trim().split('\n').pop()); } catch { return reject(new ProviderError('parse', `Copernicus: respuesta no válida ${err.slice(-200)}`)); }
      chunks.length = 0;
      if (!j.ok) {
        const kind = { auth: 'client', client: 'client', coverage: 'coverage', timeout: 'timeout', memory: 'server' }[j.kind] || 'server';
        return reject(new ProviderError(kind, `Copernicus: ${j.message}`, { status: j.kind === 'auth' ? 401 : null }));
      }
      if (!Array.isArray(j.results) || j.results.length !== pts.length) return reject(new ProviderError('parse', 'Copernicus: número de resultados distinto'));
      onStats({ at: Date.now(), region, points: pts.length, seconds: j.seconds, peakMB: Math.max(peakMB, j.stats?.peakMB || 0), mode: j.stats?.mode, reads: j.stats?.reads, warnings: j.warnings || [] });
      resolve(j.results.map(fromColumns));
    });
    child.stdin.end(JSON.stringify({ region, points: pts.map((p) => ({ lat: p.lat, lon: p.lon })) }));
  });
}

// Columnas → filas horarias { t, waveHeight, … } (lo que falta queda null: nunca se rellena)
const KEYS = ['waveHeight', 'waveDir', 'wavePeriod', 'swellHeight', 'swellDir', 'swellPeriod', 'sst', 'curVel', 'curDir', 'seaLevel'];
export function fromColumns(r) {
  if (Array.isArray(r.series)) return r;
  const series = (r.t || []).map((t, i) => { const o = { t }; for (const k of KEYS) o[k] = r.v?.[k]?.[i] ?? null; return o; });
  return { gridLat: r.gridLat, gridLon: r.gridLon, searchedSea: r.searchedSea, hasData: r.hasData, series };
}

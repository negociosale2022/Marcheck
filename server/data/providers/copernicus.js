// Proveedor COPERNICUS MARINE (servicio marino de la Unión Europea) — fuente marina principal.
// Gratuito con registro (usuario y contraseña) y con uso comercial permitido citando la fuente.
// Modelos IBI (Iberia-Vizcaya-Irlanda, 1/36°, oleaje y física con marea) o GLOBAL (1/12°, alternativa).
// La lectura la hace server/copernicus/extract.py (Copernicus Marine Toolbox), en un proceso aparte que termina al
// acabar: así su memoria se libera. Un solo proceso a la vez y muchos puntos por proceso.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ProviderError, Budget } from '../resilience.js';

const SCRIPT = fileURLToPath(new URL('../../copernicus/extract.py', import.meta.url));
const IBI = { minLat: 26.2, maxLat: 56, minLon: -19, maxLon: 5 };

export function copernicusProvider({ region = 'ibi', username, password, python = 'python3', timeoutMs = 10 * 60000, fake = false, fakeUrl = '' }) {
  return {
    id: region === 'ibi' ? 'copernicus' : 'copernicus-global',
    label: region === 'ibi' ? 'Copernicus Marine (modelo IBI)' : 'Copernicus Marine (modelo global)',
    kinds: ['marine'],
    batchMax: 200,
    budget: new Budget({ perHour: 120 }),
    rate: { perSecond: 1, concurrency: 1 }, // un solo proceso de lectura a la vez (memoria)
    maxKm: region === 'ibi' ? 15 : 15,
    supports: (kind, p) => region !== 'ibi' || (p.lat >= IBI.minLat && p.lat <= IBI.maxLat && p.lon >= IBI.minLon && p.lon <= IBI.maxLon),
    cost: () => 1,
    fetch: (kind, pts) => runExtract({ region, pts, username, password, python, timeoutMs, fake, fakeUrl }),
  };
}

export function runExtract({ region, pts, username, password, python, timeoutMs, fake, fakeUrl }) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, COPERNICUSMARINE_SERVICE_USERNAME: username || '', COPERNICUSMARINE_SERVICE_PASSWORD: password || '', COPERNICUSMARINE_DISABLE_SSL_CONTEXT: '' };
    if (fake) { env.COPERNICUS_FAKE = '1'; env.COPERNICUS_FAKE_URL = fakeUrl; } else delete env.COPERNICUS_FAKE;
    const child = spawn('nice', ['-n', '10', python, SCRIPT], { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '', done = false;
    const timer = setTimeout(() => { if (!done) { done = true; child.kill('SIGKILL'); reject(new ProviderError('timeout', `Copernicus: sin respuesta en ${Math.round(timeoutMs / 60000)} min`)); } }, timeoutMs);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { if (err.length < 4000) err += d; });
    child.on('error', (e) => { if (done) return; done = true; clearTimeout(timer); reject(new ProviderError('client', `Copernicus: no se puede ejecutar Python (${e.code || e.message})`)); });
    child.on('close', () => {
      if (done) return; done = true; clearTimeout(timer);
      let j;
      try { j = JSON.parse(out.trim().split('\n').pop()); } catch { return reject(new ProviderError('parse', `Copernicus: respuesta no válida ${err.slice(-200)}`)); }
      if (!j.ok) {
        const kind = { auth: 'client', client: 'client', coverage: 'coverage', timeout: 'timeout' }[j.kind] || 'server';
        return reject(new ProviderError(kind, `Copernicus: ${j.message}`, { status: j.kind === 'auth' ? 401 : null }));
      }
      if (!Array.isArray(j.results) || j.results.length !== pts.length) return reject(new ProviderError('parse', 'Copernicus: número de resultados distinto'));
      resolve(j.results);
    });
    child.stdin.end(JSON.stringify({ region, points: pts.map((p) => ({ lat: p.lat, lon: p.lon })) }));
  });
}

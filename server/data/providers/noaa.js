// Proveedor NOAA WaveWatch III (modelo global de oleaje de EE. UU.) vía ERDDAP — alternativa GRATUITA e independiente
// de Copernicus. Datos de dominio público, sin clave. Solo oleaje (altura, periodo, dirección y mar de fondo):
// temperatura del agua, corrientes y mareas quedan «Sin datos». Resolución gruesa (0,5° ≈ 50 km): la ficha indica
// la distancia real al punto del modelo y no se usa si está a más de 35 km.
// Dos réplicas: PacIOOS (Universidad de Hawái) y NOAA CoastWatch.
import { request, ProviderError, Budget } from '../resilience.js';

export const NOAA_MIRRORS = [
  { base: 'https://pae-paha.pacioos.hawaii.edu/erddap', id: 'ww3_global' },
  { base: 'https://coastwatch.pfeg.noaa.gov/erddap', id: 'NWW3_Global_Best' },
];
const VARS = { Thgt: 'waveHeight', Tper: 'wavePeriod', Tdir: 'waveDir', shgt: 'swellHeight', sper: 'swellPeriod', sdir: 'swellDir' };

export function noaaProvider({ userAgent, mirrors = NOAA_MIRRORS }) {
  return {
    id: 'noaa', label: 'NOAA WaveWatch III (oleaje, modelo global)', kinds: ['marine'], batchMax: 1,
    budget: new Budget({ perMinute: 60, perDay: 4000 }),
    rate: { perSecond: 2, concurrency: 2 },
    backgroundShare: 0.5,
    maxKm: 35,
    supports: () => true,
    cost: () => 2,
    async fetch(kind, pts) {
      let last;
      for (const m of mirrors) {
        try { return [await fetchPoint(m, pts[0], userAgent)]; } catch (e) { last = e; if (e.kind === 'coverage') throw e; }
      }
      throw last;
    },
  };
}

const lon360 = (lon) => ((lon % 360) + 360) % 360;
const q = (s) => encodeURIComponent(s).replace(/%2C/g, ',');
async function getJson(url, ua) {
  const r = await request(url, { headers: { 'User-Agent': ua, Accept: 'application/json' }, timeoutMs: 20000 });
  try { return JSON.parse(r.body.toString('utf8')); } catch { throw new ProviderError('parse', 'NOAA: respuesta no válida'); }
}

export async function fetchPoint(m, p, ua) {
  const lat = p.lat, lon = lon360(p.lon);
  // 1) celda de mar más cercana: último instante en una ventana de ±0,5°
  const win = `[(last)][(0.0)][(${(lat - 0.5).toFixed(2)}):1:(${(lat + 0.5).toFixed(2)})][(${(lon - 0.5).toFixed(2)}):1:(${(lon + 0.5).toFixed(2)})]`;
  const j1 = await getJson(`${m.base}/griddap/${m.id}.json?${q('Thgt' + win)}`, ua);
  const cols = j1.table?.columnNames || [];
  const iLa = cols.indexOf('latitude'), iLo = cols.indexOf('longitude'), iV = cols.indexOf('Thgt');
  const wet = (j1.table?.rows || []).filter((r) => typeof r[iV] === 'number')
    .map((r) => ({ la: r[iLa], lo: r[iLo], d: Math.hypot(r[iLa] - lat, (r[iLo] - lon) * Math.cos((lat * Math.PI) / 180)) }))
    .sort((a, b) => a.d - b.d);
  if (!wet.length) return { gridLat: null, gridLon: null, series: [], hasData: false, maxKm: 35 };
  const c = wet[0];
  // 2) serie temporal en esa celda (desde hace 26 h hasta el final de la previsión)
  const from = new Date(Date.now() - 26 * 3600e3).toISOString().slice(0, 13) + ':00:00Z';
  const sel = `[(${from}):1:(last)][(0.0)][(${c.la})][(${c.lo})]`;
  const j2 = await getJson(`${m.base}/griddap/${m.id}.json?${q(Object.keys(VARS).map((v) => v + sel).join(','))}`, ua);
  return parseErddap(j2, c);
}

export function parseErddap(j, c) {
  const cols = j?.table?.columnNames;
  if (!Array.isArray(cols)) throw new ProviderError('parse', 'NOAA: falta table');
  const it = cols.indexOf('time');
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const series = j.table.rows.map((r) => {
    const s = { t: Math.round(Date.parse(r[it]) / 1000), sst: null, curVel: null, curDir: null, seaLevel: null };
    for (const [src, dst] of Object.entries(VARS)) { const i = cols.indexOf(src); s[dst] = i >= 0 ? num(r[i]) : null; }
    return s;
  });
  const gLon = c.lo > 180 ? c.lo - 360 : c.lo;
  return { gridLat: c.la, gridLon: gLon, series, hasData: series.some((s) => s.waveHeight != null), maxKm: 35 };
}

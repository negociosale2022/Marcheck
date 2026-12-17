// Proveedor AEMET OpenData — predicción horaria por municipio (fuente oficial española).
// Gratuito con clave (AEMET_API_KEY), reutilización permitida citando a AEMET. Límite por clave no publicado
// (responde 429 si se supera): se usa con un ritmo muy prudente y como alternativa, no como fuente principal.
// Cada consulta son DOS peticiones: la primera devuelve la dirección de los datos; la segunda, los datos (ISO-8859-15).
// Variables: temperatura, viento medio y dirección, racha máxima, probabilidad de precipitación (en tramos de 6 h).
import { request, ProviderError, Budget } from '../resilience.js';

const DIR = { N: 0, NE: 45, E: 90, SE: 135, S: 180, SO: 225, O: 270, NO: 315 };
const latin = new TextDecoder('iso-8859-15');

export function aemetProvider({ apiKey, userAgent, base = 'https://opendata.aemet.es/opendata' }) {
  // La predicción es por municipio: varias zonas del mismo municipio comparten una sola consulta (60 min)
  const memo = new Map();
  return {
    id: 'aemet', label: 'AEMET OpenData (predicción municipal)', kinds: ['weather'], batchMax: 1,
    budget: new Budget({ perMinute: 30 }), // 2 peticiones por municipio → 15 municipios/min como máximo
    rate: { perSecond: 0.75, concurrency: 1 },
    backgroundShare: 0, // solo para usuarios que esperan (su límite no está publicado)
    supports: (kind, p) => /^\d{5}$/.test(p.muniCode || ''),
    cost: () => 2,
    async fetch(kind, pts) {
      const p = pts[0];
      const m = memo.get(p.muniCode);
      if (m && Date.now() - m.at < 3600e3) return [m.value];
      const headers = { 'User-Agent': userAgent, api_key: apiKey, Accept: 'application/json' };
      const r1 = await request(`${base}/api/prediccion/especifica/municipio/horaria/${p.muniCode}`, { headers, timeoutMs: 15000 });
      let meta;
      try { meta = JSON.parse(latin.decode(r1.body)); } catch { throw new ProviderError('parse', 'AEMET: respuesta no válida'); }
      if (meta.estado === 429) throw new ProviderError('rate-limit', 'AEMET: límite de peticiones (429)', { status: 429 });
      if (meta.estado === 401) throw new ProviderError('client', 'AEMET: clave no válida (401)', { status: 401 });
      if (meta.estado === 404) return [null];
      if (meta.estado !== 200 || !meta.datos) throw new ProviderError('server', `AEMET: estado ${meta.estado} ${meta.descripcion || ''}`);
      const r2 = await request(meta.datos, { headers, timeoutMs: 15000 });
      let data;
      try { data = JSON.parse(latin.decode(r2.body)); } catch { throw new ProviderError('parse', 'AEMET: datos no válidos'); }
      const value = parseAemetHourly(data, p.tz || tzForMuni(p.muniCode));
      memo.set(p.muniCode, { at: Date.now(), value });
      if (memo.size > 3000) memo.delete(memo.keys().next().value);
      return [value];
    },
  };
}

export const tzForMuni = (code) => (/^(35|38)/.test(code || '') ? 'Atlantic/Canary' : 'Europe/Madrid');

// Hora local (de la península o de Canarias) → segundos UTC
function localToEpoch(ymd, hour, tz) {
  const guess = Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10), hour);
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit' }).formatToParts(new Date(guess));
  const g = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  const asLocal = Date.UTC(+g.year, +g.month - 1, +g.day, +g.hour);
  return Math.round((guess - (asLocal - guess)) / 1000);
}

export function parseAemetHourly(data, tz = 'Europe/Madrid') {
  const doc = Array.isArray(data) ? data[0] : data;
  const days = doc?.prediccion?.dia;
  if (!Array.isArray(days)) throw new ProviderError('parse', 'AEMET: falta prediccion.dia');
  const byT = new Map();
  const at = (ymd, h) => { const t = localToEpoch(ymd, h, tz); if (!byT.has(t)) byT.set(t, { t, airTemp: null, wind: null, gust: null, windDir: null, precipProb: null, weatherCode: null }); return byT.get(t); };
  const n = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));
  for (const d of days) {
    const ymd = String(d.fecha || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) continue;
    for (const x of d.temperatura || []) if (/^\d{2}$/.test(x.periodo)) at(ymd, +x.periodo).airTemp = n(x.value);
    for (const x of d.vientoAndRachaMax || []) {
      if (!/^\d{2}$/.test(x.periodo || '')) continue;
      const s = at(ymd, +x.periodo);
      if (Array.isArray(x.velocidad)) {
        const dir = Array.isArray(x.direccion) ? x.direccion[0] : x.direccion;
        s.wind = n(x.velocidad[0]); s.windDir = dir === 'C' ? null : DIR[dir] ?? null;
      } else if (x.value != null) s.gust = n(x.value);
    }
    // probabilidad de precipitación por tramos «HHhh» (p. ej. «0814»): se aplica a cada hora del tramo
    for (const x of d.probPrecipitacion || []) {
      const m = /^(\d{2})(\d{2})$/.exec(x.periodo || ''); if (!m) continue;
      let h = +m[1]; const end = +m[2] === 0 ? 24 : +m[2];
      for (; h < end; h++) at(ymd, h).precipProb = n(x.value);
    }
  }
  const series = [...byT.values()].filter((s) => s.airTemp != null || s.wind != null).sort((a, b) => a.t - b.t);
  return { gridLat: null, gridLon: null, area: `municipio ${doc.nombre || ''}`.trim(), series, hasData: series.length > 0 };
}

// Proveedor MET Norway (Instituto Meteorológico de Noruega) — Locationforecast 2.0 «complete».
// Gratuito, datos CC BY 4.0 / NLOD (uso comercial permitido citando «Datos de MET Norway»). Cobertura mundial.
// Condiciones: identificarse con User-Agent (nombre de la app + contacto), menos de 20 peticiones/s en total,
// no repetir antes de la hora de la cabecera Expires y usar If-Modified-Since. Sin cupo diario.
// Variables: temperatura, viento, racha (hasta ~60 h), dirección. La probabilidad de lluvia solo existe en el área
// nórdica: en España queda vacía (no se inventa).
import { request, ProviderError, Budget } from '../resilience.js';

export function metnoProvider({ userAgent, url = 'https://api.met.no/weatherapi/locationforecast/2.0/complete', perSecond = 8 }) {
  const memo = new Map(); // clave → { lastModified, expires, value }
  return {
    id: 'metno', label: 'MET Norway (Locationforecast)', kinds: ['weather'], batchMax: 1,
    budget: new Budget({ perMinute: Math.max(600, perSecond * 60) }), // siempre por debajo de 20/s
    rate: { perSecond, concurrency: 4 },
    supports: () => true,
    cost: () => 1,
    async fetch(kind, pts) {
      const p = pts[0];
      const lat = p.lat.toFixed(4), lon = p.lon.toFixed(4), key = `${lat},${lon}`;
      const m = memo.get(key);
      if (m && Date.now() < m.expires) return [{ ...m.value, ttlHintMs: m.expires - Date.now() }]; // MET pide no repetir antes de Expires
      const headers = { 'User-Agent': userAgent, Accept: 'application/json' };
      if (m?.lastModified) headers['If-Modified-Since'] = m.lastModified;
      const r = await request(`${url}?lat=${lat}&lon=${lon}`, { headers, timeoutMs: 15000 });
      const expires = Date.parse(r.headers.get('expires') || '') || Date.now() + 30 * 60000;
      if (r.status === 304 && m) { m.expires = expires; return [{ ...m.value, ttlHintMs: expires - Date.now() }]; }
      let json;
      try { json = JSON.parse(r.body.toString('utf8')); } catch { throw new ProviderError('parse', 'respuesta no válida'); }
      const value = parseMetno(json);
      memo.set(key, { lastModified: r.headers.get('last-modified'), expires, value });
      if (memo.size > 3000) memo.delete(memo.keys().next().value);
      return [{ ...value, ttlHintMs: expires - Date.now() }];
    },
  };
}

const MS_TO_KMH = 3.6;
export function parseMetno(json) {
  const ts = json?.properties?.timeseries;
  if (!Array.isArray(ts)) throw new ProviderError('parse', 'MET Norway: falta timeseries');
  const num = (v) => (typeof v === 'number' ? v : null);
  const series = ts.map((e) => {
    const d = e.data?.instant?.details || {};
    const n1 = e.data?.next_1_hours?.details || {};
    return {
      t: Math.round(Date.parse(e.time) / 1000),
      airTemp: num(d.air_temperature),
      wind: num(d.wind_speed) != null ? +(d.wind_speed * MS_TO_KMH).toFixed(1) : null,
      gust: num(d.wind_speed_of_gust) != null ? +(d.wind_speed_of_gust * MS_TO_KMH).toFixed(1) : null,
      windDir: num(d.wind_from_direction),
      precipProb: num(n1.probability_of_precipitation),
      weatherCode: null,
    };
  });
  const [lon, lat] = json.geometry?.coordinates || [];
  return { gridLat: lat ?? null, gridLon: lon ?? null, series, hasData: series.some((s) => s.wind != null || s.airTemp != null) };
}

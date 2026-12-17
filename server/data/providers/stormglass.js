// Proveedor Stormglass (datos marinos) — de pago para uso comercial (Small 19 €/mes: 500 peticiones/día;
// Medium 49 €/mes: 5.000/día; Large 129 €/mes: 25.000/día). Una petición = una ubicación.
// Solo se activa con STORMGLASS_API_KEY. Se usa como ALTERNATIVA para el mar cuando falla el proveedor principal.
// No incluye nivel del mar en esta consulta (sería otra petición): sin él, las mareas quedan «sin datos».
import { request, ProviderError, Budget } from '../resilience.js';

const PARAMS = ['waveHeight', 'waveDirection', 'wavePeriod', 'swellHeight', 'swellDirection', 'swellPeriod', 'waterTemperature', 'currentSpeed', 'currentDirection'];

export function stormglassProvider({ apiKey, dailyRequests = 500, url = 'https://api.stormglass.io/v2/weather/point' }) {
  const budget = new Budget({ perDay: Math.max(1, Math.floor(dailyRequests * 0.95)) });
  return {
    id: 'stormglass', label: 'Stormglass (marino)', kinds: ['marine'], batchMax: 1,
    budget, rate: { perSecond: 5, concurrency: 4 },
    backgroundShare: 0.5, // como máximo la mitad del cupo diario para actualizaciones programadas; el resto, para usuarios
    supports: () => true,
    cost: () => 1,
    async fetch(kind, pts) {
      const p = pts[0];
      const start = Math.floor(Date.now() / 1000) - 26 * 3600, end = start + 4 * 86400;
      const q = new URLSearchParams({ lat: p.lat.toFixed(4), lng: p.lon.toFixed(4), params: PARAMS.join(','), source: 'sg', start: String(start), end: String(end) });
      const r = await request(`${url}?${q}`, { headers: { Authorization: apiKey }, timeoutMs: 15000 });
      let json;
      try { json = JSON.parse(r.body.toString('utf8')); } catch { throw new ProviderError('parse', 'Stormglass: respuesta no válida'); }
      if (json?.errors) throw new ProviderError('client', `Stormglass: ${JSON.stringify(json.errors).slice(0, 160)}`);
      return [parseStormglass(json, p)];
    },
  };
}

export function parseStormglass(json, p) {
  if (!Array.isArray(json?.hours)) throw new ProviderError('parse', 'Stormglass: falta hours');
  const v = (h, k) => { const o = h[k]; if (!o || typeof o !== 'object') return null; const x = o.sg ?? Object.values(o)[0]; return typeof x === 'number' ? x : null; };
  const series = json.hours.map((h) => ({
    t: Math.round(Date.parse(h.time) / 1000),
    waveHeight: v(h, 'waveHeight'), waveDir: v(h, 'waveDirection'), wavePeriod: v(h, 'wavePeriod'),
    swellHeight: v(h, 'swellHeight'), swellDir: v(h, 'swellDirection'), swellPeriod: v(h, 'swellPeriod'),
    sst: v(h, 'waterTemperature'),
    curVel: v(h, 'currentSpeed') != null ? +(v(h, 'currentSpeed') * 3.6).toFixed(2) : null, curDir: v(h, 'currentDirection'),
    seaLevel: null,
  }));
  return { gridLat: json.meta?.lat ?? p.lat, gridLon: json.meta?.lng ?? p.lon, series, hasData: series.some((s) => s.waveHeight != null || s.sst != null) };
}

// Cliente de Open-Meteo (Marine + Forecast). Peticiones por lotes de varias ubicaciones.
// IMPORTANTE: son PREVISIONES DE MODELO, no mediciones. El servidor las etiqueta como tales.
import { config } from '../config.js';

const MARINE_VARS = [
  'wave_height', 'wave_direction', 'wave_period',
  'swell_wave_height', 'swell_wave_direction', 'swell_wave_period',
  'sea_surface_temperature', 'ocean_current_velocity', 'ocean_current_direction', 'sea_level_height_msl',
];
const WEATHER_VARS = [
  'temperature_2m', 'precipitation_probability', 'wind_speed_10m', 'wind_gusts_10m', 'wind_direction_10m', 'weather_code',
];

const host = (kind) => {
  // Direcciones alternativas (instancia propia de Open-Meteo o pruebas): OPEN_METEO_MARINE_URL / OPEN_METEO_FORECAST_URL
  if (kind === 'marine' && process.env.OPEN_METEO_MARINE_URL) return process.env.OPEN_METEO_MARINE_URL;
  if (kind !== 'marine' && process.env.OPEN_METEO_FORECAST_URL) return process.env.OPEN_METEO_FORECAST_URL;
  const paid = !!config.openMeteoKey;
  if (kind === 'marine') return `https://${paid ? 'customer-' : ''}marine-api.open-meteo.com/v1/marine`;
  return `https://${paid ? 'customer-' : ''}api.open-meteo.com/v1/forecast`;
};

function buildUrl(kind, pts) {
  const p = new URLSearchParams({
    latitude: pts.map((x) => x.lat.toFixed(4)).join(','),
    longitude: pts.map((x) => x.lon.toFixed(4)).join(','),
    hourly: (kind === 'marine' ? MARINE_VARS : WEATHER_VARS).join(','),
    timeformat: 'unixtime',
    timezone: 'GMT',
    forecast_days: String(config.forecastDays),
    past_days: '1', // necesario para el cálculo de mareas alrededor de la hora actual
  });
  if (kind === 'weather') p.set('wind_speed_unit', 'kmh');
  // En Marine, ocean_current_velocity viene en km/h por defecto.
  if (config.openMeteoKey) p.set('apikey', config.openMeteoKey);
  return `${host(kind)}?${p}`;
}

async function getJson(url, tries = 3) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': config.userAgent }, signal: AbortSignal.timeout(25000) });
      const body = await res.text();
      if (res.status === 429) throw Object.assign(new Error('Límite de peticiones de Open-Meteo alcanzado (429)'), { fatal: true });
      if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}: ${body.slice(0, 200)}`);
      return JSON.parse(body);
    } catch (e) {
      last = e;
      if (e.fatal) break;
      await new Promise((r) => setTimeout(r, 1500 * 2 ** i));
    }
  }
  throw last;
}

// Devuelve un array (mismo orden que pts) de { gridLat, gridLon, series: [{t, ...}] } o null por ubicación.
export async function fetchBatch(kind, pts) {
  const out = [];
  for (let i = 0; i < pts.length; i += config.batchSize) {
    const chunk = pts.slice(i, i + config.batchSize);
    const json = await getJson(buildUrl(kind, chunk));
    const arr = Array.isArray(json) ? json : [json];
    if (arr.length !== chunk.length) throw new Error(`Open-Meteo devolvió ${arr.length} ubicaciones de ${chunk.length}`);
    for (const r of arr) out.push(normalize(kind, r));
  }
  return out;
}

function normalize(kind, r) {
  if (!r || !r.hourly || !Array.isArray(r.hourly.time)) return null;
  const h = r.hourly;
  const pick = (name, i) => (Array.isArray(h[name]) && typeof h[name][i] === 'number' ? h[name][i] : null);
  const series = h.time.map((t, i) => kind === 'marine'
    ? {
      t,
      waveHeight: pick('wave_height', i), waveDir: pick('wave_direction', i), wavePeriod: pick('wave_period', i),
      swellHeight: pick('swell_wave_height', i), swellDir: pick('swell_wave_direction', i), swellPeriod: pick('swell_wave_period', i),
      sst: pick('sea_surface_temperature', i), curVel: pick('ocean_current_velocity', i), curDir: pick('ocean_current_direction', i),
      seaLevel: pick('sea_level_height_msl', i),
    }
    : {
      t,
      airTemp: pick('temperature_2m', i), precipProb: pick('precipitation_probability', i),
      wind: pick('wind_speed_10m', i), gust: pick('wind_gusts_10m', i), windDir: pick('wind_direction_10m', i),
      weatherCode: pick('weather_code', i),
    });
  const hasData = series.some((s) => Object.entries(s).some(([k, v]) => k !== 't' && v !== null));
  return { gridLat: r.latitude, gridLon: r.longitude, series, hasData };
}

export const OPEN_METEO_INFO = {
  name: 'Open-Meteo',
  url: 'https://open-meteo.com/',
  licence: 'Datos CC BY 4.0 — Open-Meteo.com',
};

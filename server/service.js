// Núcleo de MARCHECK: estado en caché, actualización programada, puntos libres y vistas para la API.
import fs from 'node:fs';
import path from 'node:path';
import { config, SPAIN_BOUNDS } from './config.js';
import { fetchBatch as omBatch } from './sources/openmeteo.js';
import { fetchWarnings as aemetFetch, warningsFor } from './sources/aemet.js';
import { demoBatch, DEMO_WARNINGS } from './demo.js';

const fetchBatch = config.demo ? demoBatch : omBatch;
const fetchWarnings = config.demo ? async () => DEMO_WARNINGS : aemetFetch;

import { buildIndex, search as searchIndex, filterOptions, nearby as nearbyList, norm, sameBeach } from '../public/search.js';

const CACHE_FILE = path.join(config.dataDir, 'cache.json');
// Lugares destacados: se actualizan de forma programada y aparecen con color en el mapa.
const catalog = JSON.parse(fs.readFileSync(path.join(config.dataDir, 'catalog.json'), 'utf8')).places;
// Catálogo completo (OpenStreetMap), generado con scripts/build-catalog.mjs. Sus datos se piden al abrirlos y se cachean por zona.
export const allPlaces = loadBeaches();
const index = buildIndex(allPlaces);
// Localidades costeras (INE) para buscar por zona
const localities = (() => { try { return JSON.parse(fs.readFileSync(path.join(config.dataDir, 'localities.json'), 'utf8')).places; } catch { return []; } })();
const locIndex = buildIndex(localities);
const filters = filterOptions(allPlaces);

function loadBeaches() {
  const out = catalog.map((p) => ({ ...p }));
  const f = path.join(config.dataDir, 'beaches.json');
  if (!fs.existsSync(f)) { console.log('Aviso: no existe data/beaches.json. Ejecuta «npm run catalog» para cargar el catálogo completo de OpenStreetMap.'); return out; }
  const osm = JSON.parse(fs.readFileSync(f, 'utf8')).places || [];
  for (const e of osm) {
    // Si coincide con un lugar destacado (mismo nombre a menos de 2 km), se fusiona: se añaden sus nombres alternativos.
    const twin = out.find((p) => p.featured && sameBeach(p, e));
    if (twin) { twin.alt = [...new Set([...(twin.alt || []), ...e.alt, ...(e.name !== twin.name ? [e.name] : [])])]; twin.osmId = e.id; if (!twin.muniCode) twin.muniCode = e.muniCode; continue; }
    out.push(e);
  }
  console.log(`Catálogo: ${out.length} lugares (${catalog.length} destacados).`);
  return out;
}

export function searchPlaces(q, f, limit) {
  return searchIndex(index, q, f, limit).map(slim);
}
export function searchLocalities(q, f, limit = 6) {
  return searchIndex(locIndex, q, f, limit).filter((e) => !e.approx && e.score >= 40).map((e) => ({ id: e.id, name: e.name, type: 'localidad', muni: e.muni, prov: e.prov, ccaa: e.ccaa, island: e.island, lat: e.lat, lon: e.lon }));
}
const slim = (e) => ({ approx: !!e.approx, status: e.status || 'abierta', id: e.id, name: e.name, alt: e.alt, muni: e.muni, prov: e.prov, ccaa: e.ccaa, island: e.island, lat: e.lat, lon: e.lon, type: e.type, featured: !!e.featured, src: e.src });
export const filterLists = () => filters;
export const nearbyPlaces = (lat, lon, km = 12, n = 15) => nearbyList(allPlaces, lat, lon, km, n).map((e) => ({ ...slim(e), distKm: e.distKm }));
export const findPlace = (id) => allPlaces.find((p) => p.id === id);

const blankMeta = () => ({ lastOk: null, lastAttempt: null, lastError: null, lastErrorAt: null, consecutiveErrors: 0 });
const state = {
  marine: {}, weather: {}, warnings: [],
  meta: { marine: blankMeta(), weather: blankMeta(), warnings: blankMeta() },
  usage: { day: '', calls: 0, pointLocations: 0 },
};
const points = new Map(); // celda -> { at, marine, weather }
const inflight = new Map();

// ---------- persistencia ----------
export function load() {
  try {
    const s = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
    if (!!s.demo !== config.demo) return; // nunca mezclar datos de demo con reales
    Object.assign(state, s);
    log(`Caché cargada (${Object.keys(state.marine).length} ubicaciones).`);
  } catch { /* primera ejecución */ }
}
function save() {
  try {
    fs.mkdirSync(config.dataDir, { recursive: true });
    const tmp = CACHE_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ ...state, demo: config.demo }));
    fs.renameSync(tmp, CACHE_FILE);
  } catch (e) { log('No se pudo guardar la caché: ' + e.message); }
}

function log(msg) { console.log(`[${new Date().toISOString()}] ${msg}`); }

function countUsage(n) {
  const day = new Date().toISOString().slice(0, 10);
  if (state.usage.day !== day) state.usage = { day, calls: 0, pointLocations: 0 };
  state.usage.calls += n;
}

// ---------- actualización programada del catálogo ----------
async function refreshKind(kind) {
  const meta = state.meta[kind];
  meta.lastAttempt = Date.now();
  try {
    // Punto de consulta de la previsión: qLat/qLon (en el agua, cerca de la playa); la ficha mide distancias desde la playa.
    const res = await fetchBatch(kind, catalog.map((p) => ({ lat: p.qLat ?? p.lat, lon: p.qLon ?? p.lon })));
    countUsage(catalog.length);
    let ok = 0;
    res.forEach((r, i) => { if (r) { state[kind][catalog[i].id] = r; if (r.hasData) ok++; } });
    meta.lastOk = Date.now(); meta.consecutiveErrors = 0; meta.lastError = null;
    log(`${kind}: ${ok}/${catalog.length} ubicaciones con datos.`);
  } catch (e) {
    meta.lastError = e.message; meta.lastErrorAt = Date.now(); meta.consecutiveErrors++;
    log(`ERROR ${kind}: ${e.message}`);
  }
  save();
  return meta.consecutiveErrors === 0;
}

async function refreshWarnings() {
  const meta = state.meta.warnings;
  meta.lastAttempt = Date.now();
  try {
    state.warnings = await fetchWarnings();
    meta.lastOk = Date.now(); meta.consecutiveErrors = 0; meta.lastError = null;
    log(`avisos: ${state.warnings.length} avisos activos en España.`);
  } catch (e) {
    meta.lastError = e.message; meta.lastErrorAt = Date.now(); meta.consecutiveErrors++;
    log(`ERROR avisos: ${e.message}`);
  }
  save();
  return meta.consecutiveErrors === 0;
}

function schedule(fn, minutes, lastOk) {
  // Primera ejecución: inmediata si la caché es vieja; si no, cuando toque.
  const due = lastOk ? Math.max(0, lastOk + minutes * 60000 - Date.now()) : 0;
  // Si la fuente falla, se reintenta antes (cada 10 min como máximo) sin saturarla.
  setTimeout(function tick() {
    fn().then((ok) => setTimeout(tick, (ok ? minutes : Math.min(10, minutes)) * 60000), () => setTimeout(tick, 10 * 60000));
  }, due + Math.random() * 5000);
}

export function start() {
  load();
  schedule(() => refreshKind('weather'), config.weatherRefreshMin, state.meta.weather.lastOk);
  schedule(() => refreshKind('marine'), config.marineRefreshMin, state.meta.marine.lastOk);
  schedule(refreshWarnings, config.warningsRefreshMin, state.meta.warnings.lastOk);
  // Limpieza de puntos caducados
  setInterval(() => { const lim = Date.now() - config.pointTtlMin * 60000; for (const [k, v] of points) if (v.at < lim) points.delete(k); }, 10 * 60000).unref();
}

// ---------- construcción de vistas ----------
const R = 6371;
export function distKm(a, b, c, d) {
  const toR = Math.PI / 180, dLat = (c - a) * toR, dLon = (d - b) * toR;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a * toR) * Math.cos(c * toR) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

function freshness(kind, fetchedAt) {
  const limitH = { marine: config.staleMarineH, weather: config.staleWeatherH, warnings: config.staleWarningsH }[kind];
  const meta = state.meta[kind];
  const ageH = fetchedAt ? (Date.now() - fetchedAt) / 3600000 : null;
  return {
    fetchedAt: fetchedAt || null,
    stale: ageH === null || ageH > limitH,
    sourceError: meta.consecutiveErrors > 0 ? meta.lastError : null,
  };
}

function merge(marine, weather) {
  const byT = new Map();
  for (const s of marine?.series || []) byT.set(s.t, { ...s });
  for (const s of weather?.series || []) byT.set(s.t, { ...(byT.get(s.t) || { t: s.t }), ...s });
  return [...byT.values()].sort((a, b) => a.t - b.t);
}

export const MARINE_MAX_KM = 15;
export function buildView(place, marineIn, weather, fetched, extra = {}) {
  const nowT = Date.now() / 1000;
  // Datos de mar de un punto demasiado lejano: no se usan para esta ubicación (p. ej., playas de río o embalse).
  const farKm = marineIn?.hasData ? distKm(place.lat, place.lon, marineIn.gridLat, marineIn.gridLon) : 0;
  const marine = farKm > MARINE_MAX_KM ? null : marineIn;
  const all = merge(marine, weather);
  const idx = all.findLastIndex((s) => s.t <= nowT);
  const now = idx >= 0 && nowT - all[idx].t < 3 * 3600 ? all[idx] : null; // sin datos si la serie no cubre la hora actual
  const hours = all.filter((s) => s.t >= nowT - 26 * 3600 && s.t <= nowT + 49 * 3600);
  const gm = marine?.hasData ? { lat: marine.gridLat, lon: marine.gridLon, km: +distKm(place.lat, place.lon, marine.gridLat, marine.gridLon).toFixed(1) } : null;
  const gw = weather?.hasData ? { lat: weather.gridLat, lon: weather.gridLon, km: +distKm(place.lat, place.lon, weather.gridLat, weather.gridLon).toFixed(1) } : null;
  return {
    ...place,
    ...extra,
    dataKind: 'forecast', // siempre previsión de modelo; ninguna medición en esta versión
    now: now && { ...now, marineAvailable: !!marine?.hasData, weatherAvailable: !!weather?.hasData },
    hours,
    grid: { marine: gm, weather: gw, marineRejectedKm: farKm > MARINE_MAX_KM ? +farKm.toFixed(1) : null },
    warnings: warningsFor(state.warnings, place.warnKeys),
    freshness: {
      marine: freshness('marine', fetched.marine),
      weather: freshness('weather', fetched.weather),
      warnings: freshness('warnings', state.meta.warnings.lastOk),
    },
    demo: config.demo,
  };
}

export function placeView(id) {
  const p = catalog.find((x) => x.id === id);
  if (!p) return null;
  return buildView(p, state.marine[id], state.weather[id], { marine: state.meta.marine.lastOk && state.marine[id] ? state.meta.marine.lastOk : null, weather: state.meta.weather.lastOk && state.weather[id] ? state.meta.weather.lastOk : null });
}

export function summaries() {
  return catalog.map((p) => {
    const v = placeView(p.id);
    const n = v.now;
    return {
      id: p.id, name: p.name, place: p.place, region: p.region, zone: p.zone, type: p.type, lat: p.lat, lon: p.lon, facing: p.facing,
      muni: p.muni, prov: p.prov, ccaa: p.ccaa, island: p.island, status: p.status,
      now: n && { waveHeight: n.waveHeight, wavePeriod: n.wavePeriod, sst: n.sst, curVel: n.curVel, airTemp: n.airTemp, wind: n.wind, gust: n.gust, windDir: n.windDir, precipProb: n.precipProb },
      warnings: v.warnings.map((w) => ({ level: w.level, from: w.from, to: w.to })),
    };
  });
}

export function nearestPlace(lat, lon) {
  let best = null, bd = Infinity;
  for (const p of catalog) { const d = distKm(lat, lon, p.lat, p.lon); if (d < bd) { bd = d; best = p; } }
  return { place: best, km: bd };
}

// ---------- puntos libres del mapa ----------
const ipHits = new Map();
export function rateLimited(ip) {
  const m = Math.floor(Date.now() / 60000);
  const k = `${ip}|${m}`;
  const n = (ipHits.get(k) || 0) + 1;
  ipHits.set(k, n);
  if (ipHits.size > 5000) for (const key of ipHits.keys()) if (!key.endsWith(`|${m}`)) ipHits.delete(key);
  return n > config.pointPerIpPerMin;
}

export function inSpain(lat, lon) {
  const b = SPAIN_BOUNDS;
  return lat >= b.minLat && lat <= b.maxLat && lon >= b.minLon && lon <= b.maxLon;
}

// Busca datos de mar en la celda de la ubicación y, si es tierra, en anillos de celdas vecinas (≈10 y 20 km).
const RINGS = [[[0, 0]],
  [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]],
  [[2, 0], [-2, 0], [0, 2], [0, -2], [2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [-1, 2], [1, -2], [-1, -2], [2, 2], [2, -2], [-2, 2], [-2, -2]]];
async function marineNear(lat, lon, cLat, cLon) {
  const g = config.pointGridDeg;
  for (const ring of RINGS) {
    const pts = ring.map(([a, b]) => ({ lat: +(cLat + a * g).toFixed(3), lon: +(cLon + b * g).toFixed(3) }));
    const res = await fetchBatch('marine', pts);
    countUsage(pts.length);
    const ok = res.filter((r) => r?.hasData).map((r) => ({ r, d: distKm(lat, lon, r.gridLat, r.gridLon) })).sort((a, b) => a.d - b.d);
    if (ok.length) return ok[0].r;
  }
  return { hasData: false, series: [] };
}

// meta: datos del lugar (nombre, municipio…) cuando se abre una playa del catálogo o un resultado de búsqueda.
export async function pointView(lat, lon, meta = null) {
  const g = config.pointGridDeg;
  const cLat = +(Math.round(lat / g) * g).toFixed(3), cLon = +(Math.round(lon / g) * g).toFixed(3);
  const key = `${cLat},${cLon}`;
  const near = nearestPlace(lat, lon);
  const base = meta ? {
    ...meta, place: [meta.muni, meta.island && meta.island !== meta.muni ? meta.island : '', meta.prov].filter(Boolean).join(' · ') || meta.place || '',
    region: meta.ccaa || '', zone: near.place.zone, tz: near.place.tz, warnKeys: near.place.warnKeys, facing: null,
  } : {
    id: `punto-${key}`, name: 'Punto en el mar', place: near.km < 40 ? `Cerca de ${near.place.name}` : 'Punto seleccionado en el mapa',
    region: near.km < 40 ? near.place.ccaa || near.place.region : '', zone: near.place.zone, type: 'punto', lat, lon, tz: near.place.tz, warnKeys: near.place.warnKeys, facing: null,
  };
  let entry = points.get(key);
  const fresh = entry && Date.now() - entry.at < config.pointTtlMin * 60000;
  if (!fresh) {
    if (!inflight.has(key)) {
      const today = new Date().toISOString().slice(0, 10);
      if (state.usage.day === today && state.usage.pointLocations >= config.pointDailyBudget) {
        if (near.km <= 30) return { ...placeView(near.place.id), fallbackFrom: { lat, lon, km: +near.km.toFixed(1), reason: 'budget' } };
        return { unavailable: true, reason: 'Datos temporalmente no disponibles para esta zona. Prueba con una playa destacada.' };
      }
      inflight.set(key, (async () => {
        const [m, w] = await Promise.all([marineNear(cLat, cLon, cLat, cLon), fetchBatch('weather', [{ lat: cLat, lon: cLon }])]);
        countUsage(1);
        state.usage.pointLocations++;
        const e = { at: Date.now(), marine: m, weather: w[0] };
        points.set(key, e);
        if (points.size > config.pointCacheMax) points.delete(points.keys().next().value);
        return e;
      })().finally(() => inflight.delete(key)));
    }
    try { entry = await inflight.get(key); } catch (e) {
      if (!entry) return { unavailable: true, reason: 'Datos temporalmente no disponibles (la fuente no responde).' };
    }
  }
  const view = buildView({ ...base, lat, lon }, entry.marine, entry.weather, { marine: entry.at, weather: entry.at }, { cell: { lat: cLat, lon: cLon } });
  if (!entry.marine?.hasData) view.noMarine = true;
  return view;
}

// Playa del catálogo: si es destacada, sus datos programados; si no, la previsión de su zona.
export async function beachView(id) {
  const p = findPlace(id);
  if (!p) return null;
  const trust = { status: p.status || 'abierta', notes: p.notes || [], sources: p.src || [] };
  if (p.featured) return { ...placeView(p.id), alt: p.alt, ...trust };
  return pointView(p.lat, p.lon, { id: p.id, name: p.name, alt: p.alt, muni: p.muni, prov: p.prov, ccaa: p.ccaa, island: p.island, type: p.type, src: Array.isArray(p.src) ? p.src[0] : p.src, ...trust });
}

export function status() {
  return {
    demo: config.demo,
    sources: {
      marine: { ...state.meta.marine, refreshMin: config.marineRefreshMin, provider: 'Open-Meteo Marine (previsión de modelo)' },
      weather: { ...state.meta.weather, refreshMin: config.weatherRefreshMin, provider: 'Open-Meteo Forecast (previsión de modelo)' },
      warnings: { ...state.meta.warnings, refreshMin: config.warningsRefreshMin, provider: 'AEMET Meteoalerta (RSS)', count: state.warnings.length },
    },
    usageToday: state.usage,
    pointCacheSize: points.size,
    catalogSize: catalog.length,
    searchCatalogSize: allPlaces.length,
    serverTime: Date.now(),
  };
}

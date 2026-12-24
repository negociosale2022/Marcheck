// Núcleo de MARCHECK: catálogo, búsqueda y vistas para la API. Los datos meteorológicos y marinos los obtiene
// la pasarela (server/data/gateway.js) desde el servidor, con caché compartida y proveedores alternativos.
import fs from 'node:fs';
import path from 'node:path';
import { config, SPAIN_BOUNDS } from './config.js';
import { viewData } from '../public/datacore.js';
import { fetchWarnings as aemetFetch, warningsFor } from './sources/aemet.js';
import { DEMO_WARNINGS } from './demo.js';
import { Gateway } from './data/gateway.js';
import { CoastGrid, cellOf } from './data/grid.js';
import { buildProviders, lastCopernicus } from './data/setup.js';
import { makeSchedule } from './data/schedule.js';

const fetchWarnings = config.demo ? async () => DEMO_WARNINGS : aemetFetch;

import { buildIndex, search as searchIndex, filterOptions, nearby as nearbyList, norm, sameBeach } from '../public/search.js';

const CACHE_FILE = path.join(config.dataDir, 'warnings.json');
// Lugares destacados: se actualizan de forma programada y aparecen con color en el mapa.
const catalog = JSON.parse(fs.readFileSync(path.join(config.catalogDir, 'catalog.json'), 'utf8')).places;
// Catálogo completo (OpenStreetMap), generado con scripts/build-catalog.mjs. Sus datos se piden al abrirlos y se cachean por zona.
export const allPlaces = loadBeaches();
const index = buildIndex(allPlaces);
// Localidades costeras (INE) para buscar por zona
const localities = (() => { try { return JSON.parse(fs.readFileSync(path.join(config.catalogDir, 'localities.json'), 'utf8')).places; } catch { return []; } })();
const locIndex = buildIndex(localities);
const filters = filterOptions(allPlaces);

function loadBeaches() {
  const out = catalog.map((p) => ({ ...p }));
  const f = path.join(config.catalogDir, 'beaches.json');
  if (!fs.existsSync(f)) { console.log('Aviso: no existe data/beaches.json. Ejecuta «npm run catalog» para cargar el catálogo completo de OpenStreetMap.'); return out; }
  const osm = JSON.parse(fs.readFileSync(f, 'utf8')).places || [];
  for (const e of osm) {
    // Si coincide con un lugar destacado (mismo nombre a menos de 2 km), se fusiona: se añaden sus nombres alternativos.
    const twin = out.find((p) => p.featured && sameBeach(p, e));
    if (twin) { twin.alt = [...new Set([...(twin.alt || []), ...e.alt, ...(e.name !== twin.name ? [e.name] : [])])]; twin.osmId = e.id; (twin.aliases ||= []).push(e.id); if (!twin.muniCode) twin.muniCode = e.muniCode; continue; }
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
const byId = new Map();
for (const p of allPlaces) { byId.set(p.id, p); for (const a of p.aliases || []) if (!byId.has(a)) byId.set(a, p); }
// Busca por identificador (también los de OpenStreetMap que se fusionaron con un lugar destacado)
export const findPlace = (id) => byId.get(id);


function log(msg) { console.log(`[${new Date().toISOString()}] ${msg}`); }

// ---------- pasarela de datos (caché compartida + proveedores) ----------
const { providers, chains } = buildProviders(config, log);
export const schedule = makeSchedule({ hours: config.updateHours, tz: config.updateTz, everyMin: config.updateEveryMin });
export const gateway = new Gateway({
  providers, chains, dataDir: config.dataDir, log, schedule,
  ttlMin: { marine: config.marineRefreshMin, weather: config.weatherRefreshMin, extra: config.weatherRefreshMin },
});
const grid = new CoastGrid({
  gateway, featured: catalog, places: allPlaces, log,
  ttlMin: { marine: config.marineRefreshMin, weather: config.weatherRefreshMin },
  dynamic: { maxCells: 3000, perIpPerDay: config.dynamicPerIpPerDay, perDay: config.dynamicPerDay },
});

// ---------- avisos oficiales de AEMET ----------
const blankMeta = () => ({ lastOk: null, lastAttempt: null, lastError: null, lastErrorAt: null, consecutiveErrors: 0 });
const warn = { list: [], meta: blankMeta() };
function loadWarnings() {
  try { const s = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')); if (!!s.demo === config.demo) Object.assign(warn, { list: s.list, meta: s.meta }); } catch { /* primera ejecución */ }
}
function saveWarnings() {
  try { fs.mkdirSync(config.dataDir, { recursive: true }); fs.writeFileSync(CACHE_FILE + '.tmp', JSON.stringify({ ...warn, demo: config.demo })); fs.renameSync(CACHE_FILE + '.tmp', CACHE_FILE); } catch (e) { log('No se pudieron guardar los avisos: ' + e.message); }
}
async function refreshWarnings() {
  const meta = warn.meta;
  meta.lastAttempt = Date.now();
  try {
    warn.list = await fetchWarnings();
    meta.lastOk = Date.now(); meta.consecutiveErrors = 0; meta.lastError = null;
    log(`avisos: ${warn.list.length} avisos activos en España.`);
  } catch (e) {
    meta.lastError = e.message; meta.lastErrorAt = Date.now(); meta.consecutiveErrors++;
    log(`ERROR avisos: ${e.message}`);
  }
  saveWarnings();
  return meta.consecutiveErrors === 0;
}

let started = false;
export function start() {
  if (started) return; started = true;
  loadWarnings();
  const due = warn.meta.lastOk ? Math.max(0, warn.meta.lastOk + config.warningsRefreshMin * 60000 - Date.now()) : 0;
  setTimeout(function tick() {
    refreshWarnings().then((ok) => setTimeout(tick, (ok ? config.warningsRefreshMin : Math.min(10, config.warningsRefreshMin)) * 60000));
  }, due + Math.random() * 3000);
  grid.start(config.schedulerTickMs);
  log(`Actualización de datos: solo a las ${schedule.everyMin ? `cada ${schedule.everyMin} min (PRUEBAS)` : schedule.hours.map((h) => String(h).padStart(2, '0') + ':00').join(' y ') + ` (${schedule.tz})`}. Próxima: ${schedule.label(schedule.nextSlot())}.`);
  log(`Malla costera: ${grid.fixed.length} ubicaciones fijas (85 destacadas + zonas del catálogo de ${allPlaces.length} lugares).`);
  const bye = () => { gateway.persist(); saveWarnings(); process.exit(0); };
  process.once('SIGTERM', bye); process.once('SIGINT', bye);
}

// ---------- construcción de vistas ----------
const R = 6371;
export function distKm(a, b, c, d) {
  const toR = Math.PI / 180, dLat = (c - a) * toR, dLon = (d - b) * toR;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a * toR) * Math.cos(c * toR) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

const STALE_H = { marine: config.staleMarineH, weather: config.staleWeatherH, extra: config.staleWeatherH, warnings: config.staleWarningsH };
const MAX_H = { marine: config.maxMarineH, weather: config.maxWeatherH, extra: config.maxWeatherH };
const ageH = (e) => (e?.fetchedAt ? (Date.now() - e.fetchedAt) / 3600000 : Infinity);
// Una entrada solo se usa si existe y no es demasiado antigua. Nunca se presenta un dato viejo como actual.
const usable = (kind, e) => (e && !e.missing && Array.isArray(e.series) && ageH(e) <= MAX_H[kind] ? e : null);
const madrid = (ms) => new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(ms));

function freshness(kind, e) {
  const ok = usable(kind, e);
  return {
    fetchedAt: ok?.fetchedAt || null,
    stale: !ok || ageH(ok) > STALE_H[kind],
    sourceError: e?.missing ? e.error : e?.lastError || null,
    provider: ok?.providerLabel || null,
    providerId: ok?.provider || null,
    lastAvailableAt: e?.fetchedAt || null, // aunque sea demasiado antigua para mostrarse
  };
}

export { MARINE_MAX_KM } from '../public/datacore.js';
// Mejor fuente por parámetro: el tiempo sale de MET Norway; lo que MET no da para una hora (probabilidad de lluvia
// en España, rachas más allá de ~60 h…) se toma de AEMET para ESA hora, si AEMET lo da. Nunca se inventa: si ninguna
// fuente da un parámetro, queda vacío y la ficha dice «No disponible».
const FILL = ['precipProb', 'gust', 'wind', 'windDir', 'airTemp'];
const PARAM_NAMES = { precipProb: 'Probabilidad de lluvia', gust: 'Rachas', wind: 'Viento', windDir: 'Dirección del viento', airTemp: 'Temperatura del aire' };
function complement(w, x) {
  if (!x?.hasData) return { w, filled: {} };
  if (!w) return { w: x, filled: {}, whole: true };
  const xs = new Map(x.series.map((s) => [s.t, s]));
  const filled = {};
  const series = w.series.map((s) => {
    const a = xs.get(s.t);
    if (!a) return s;
    const o = { ...s };
    for (const k of FILL) if (o[k] == null && a[k] != null) { o[k] = a[k]; filled[k] = (filled[k] || 0) + 1; }
    return o;
  });
  return { w: { ...w, series }, filled };
}

export function buildView(place, mEntry, wEntry, extra = {}, xEntry = null) {
  const m = usable('marine', mEntry), x = usable('extra', xEntry);
  const { w, filled, whole } = complement(usable('weather', wEntry), x);
  const { now, hours, grid: g } = viewData(place, m, w);
  // origen de cada parámetro del tiempo (los completados con AEMET se indican uno a uno)
  const params = {};
  for (const k of FILL) if (filled[k]) params[k] = { name: PARAM_NAMES[k], provider: x.providerLabel, fetchedAt: x.fetchedAt };
  return {
    ...place,
    ...extra,
    dataKind: 'forecast', // siempre previsión de modelo; ninguna medición en esta versión
    now, hours, grid: g,
    warnings: warningsFor(warn.list, place.warnKeys),
    freshness: { marine: freshness('marine', mEntry), weather: whole ? freshness('extra', xEntry) : freshness('weather', wEntry), params, schedule: scheduleInfo(), warnings: { fetchedAt: warn.meta.lastOk, stale: !warn.meta.lastOk || (Date.now() - warn.meta.lastOk) / 3600000 > STALE_H.warnings, sourceError: warn.meta.consecutiveErrors ? warn.meta.lastError : null } },
    noMarine: !!m && !m.hasData, // el proveedor responde, pero no hay mar en este punto (tierra)
    marineError: !m && !!(mEntry?.missing || mEntry?.lastError || !mEntry),
    demo: config.demo,
  };
}

// Información del horario de actualización para la web
export function scheduleInfo() {
  const now = Date.now(), last = schedule.lastSlot(now), next = schedule.nextSlot(now);
  return { hours: schedule.hours, tz: schedule.tz, lastSlot: last, lastLabel: schedule.label(last), nextSlot: next, nextLabel: schedule.label(next) };
}

// AEMET por municipio: una entrada compartida por todas las zonas del mismo municipio
const extraFor = (pt) => (pt.muniCode && gateway.meta.muniRep[pt.muniCode] ? gateway.store.get(gateway.meta.muniRep[pt.muniCode]) || null : null);

const seaPointFor = (pt) => { const s = gateway.meta.seaPoint[Gateway.key('marine', pt)]; return s ? { ...pt, lat: s.lat, lon: s.lon } : pt; };
const featuredPoint = (p) => grid.pointForPlace(p);

// Lugar destacado, solo desde la caché (no consulta a ningún proveedor). Lo usa el listado de la portada.
export function placeView(id) {
  const p = catalog.find((x) => x.id === id);
  if (!p) return null;
  const pt = featuredPoint(p);
  return buildView(p, gateway.peek('marine', seaPointFor(pt)), gateway.peek('weather', pt), {}, extraFor(pt));
}

let sumCache = { at: 0, data: null };
export function summaries() {
  if (sumCache.data && Date.now() - sumCache.at < 60000) return sumCache.data;
  const data = catalog.map((p) => {
    const v = placeView(p.id);
    const n = v.now;
    return {
      id: p.id, name: p.name, place: p.place, region: p.region, zone: p.zone, type: p.type, lat: p.lat, lon: p.lon, qLat: p.qLat, qLon: p.qLon, facing: p.facing,
      muni: p.muni, prov: p.prov, ccaa: p.ccaa, island: p.island, status: p.status,
      now: n && { waveHeight: n.waveHeight, wavePeriod: n.wavePeriod, sst: n.sst, curVel: n.curVel, airTemp: n.airTemp, wind: n.wind, gust: n.gust, windDir: n.windDir, precipProb: n.precipProb },
      warnings: v.warnings.map((w) => ({ level: w.level, from: w.from, to: w.to })),
    };
  });
  sumCache = { at: Date.now(), data };
  return data;
}

export function nearestPlace(lat, lon) {
  let best = null, bd = Infinity;
  for (const p of catalog) { const d = distKm(lat, lon, p.lat, p.lon); if (d < bd) { bd = d; best = p; } }
  return { place: best, km: bd };
}

// ---------- protección contra abusos ----------
const ipHits = new Map();
export function rateLimited(ip, max = config.pointPerIpPerMin) {
  const m = Math.floor(Date.now() / 60000);
  const k = `${ip}|${m}`;
  const n = (ipHits.get(k) || 0) + 1;
  ipHits.set(k, n);
  if (ipHits.size > 20000) for (const key of ipHits.keys()) if (!key.endsWith(`|${m}`)) ipHits.delete(key);
  return n > max;
}

export function inSpain(lat, lon) {
  const b = SPAIN_BOUNDS;
  return lat >= b.minLat && lat <= b.maxLat && lon >= b.minLon && lon <= b.maxLon;
}

// Datos de un punto: los lugares del catálogo usan su ubicación de la malla precalculada (casi siempre ya en caché);
// los puntos libres, su celda de 0,1° (con límites diarios por usuario).
async function fetchFor(pt) {
  const [m, w] = await Promise.all([grid.marine(pt, { waitMs: 12000 }), gateway.get('weather', pt, { waitMs: 12000 })]);
  return { m, w, x: extraFor(pt) }; // AEMET (complemento): solo de la actualización programada
}

function noDataReply(base, m, w) {
  const last = Math.max(m?.fetchedAt || 0, w?.fetchedAt || 0);
  const errs = [...new Set([m?.missing ? m.error : m?.lastError, w?.missing ? w.error : w?.lastError].filter(Boolean))];
  return {
    unavailable: true,
    reason: last
      ? `Ningún proveedor de datos responde ahora mismo. La última previsión disponible es del ${madrid(last)} y es demasiado antigua para mostrarla como actual.`
      : 'Ningún proveedor de datos ha podido dar la previsión de esta zona todavía. El servidor lo reintentará automáticamente.',
    lastAvailableAt: last || null,
    serverError: errs.join(' · ') || null,
    retryInS: last ? 60 : 20, // el navegador reintenta solo (p. ej. mientras llega la primera lectura de Copernicus)
    name: base.name,
  };
}

export async function pointView(lat, lon, meta = null, ip = '') {
  const cell = cellOf(lat, lon);
  const key = `${cell.lat},${cell.lon}`;
  const near = nearestPlace(lat, lon);
  const base = meta ? {
    ...meta, place: [meta.muni, meta.island && meta.island !== meta.muni ? meta.island : '', meta.prov].filter(Boolean).join(' · ') || meta.place || '',
    region: meta.ccaa || '', zone: near.place.zone, tz: near.place.tz, warnKeys: near.place.warnKeys, facing: null,
  } : {
    id: `punto-${key}`, name: 'Punto en el mar', place: near.km < 40 ? `Cerca de ${near.place.name}` : 'Punto seleccionado',
    region: near.km < 40 ? near.place.ccaa || near.place.region : '', zone: near.place.zone, type: 'punto', lat, lon, tz: near.place.tz, warnKeys: near.place.warnKeys, facing: null,
  };
  const pt = meta?.catalogPoint || { ...cell, muniCode: meta?.muniCode, tz: base.tz };
  if (!meta?.catalogPoint) {
    const allow = grid.allowDynamic(pt, ip);
    if (!allow.ok) {
      if (near.km <= 30) return { ...placeView(near.place.id), fallbackFrom: { lat, lon, km: +near.km.toFixed(1), reason: 'quota' }, quotaNote: allow.reason };
      return { unavailable: true, reason: allow.reason };
    }
  }
  const { m, w, x } = await fetchFor(pt);
  if (!usable('marine', m) && !usable('weather', w) && !usable('extra', x)) return noDataReply(base, m, w);
  return buildView({ ...base, lat, lon }, m, w, { cell }, x);
}

// Playa del catálogo: destacada (sus datos programados) o del catálogo completo (la celda precalculada de su zona).
export async function beachView(id, ip = '') {
  const p = findPlace(id);
  if (!p) return null;
  const trust = { status: p.status || 'abierta', notes: p.notes || [], sources: p.src || [] };
  if (p.featured) {
    const pt = featuredPoint(p);
    const { m, w, x } = await fetchFor(pt);
    if (!usable('marine', m) && !usable('weather', w) && !usable('extra', x)) return noDataReply(p, m, w);
    return { ...buildView(p, m, w, {}, x), alt: p.alt, ...trust };
  }
  return pointView(p.lat, p.lon, { id: p.id, name: p.name, alt: p.alt, muni: p.muni, prov: p.prov, ccaa: p.ccaa, island: p.island, type: p.type, src: Array.isArray(p.src) ? p.src[0] : p.src, muniCode: p.muniCode, catalogPoint: grid.pointForPlace(p), ...trust }, ip);
}

// Estado reducido para la portada (sin detalles internos de proveedores)
export function publicStatus() { const s = status(); return { demo: s.demo, sources: s.sources, schedule: scheduleInfo(), catalogSize: s.catalogSize, searchCatalogSize: s.searchCatalogSize, serverTime: s.serverTime }; }

// ---------- estado (para /api/status y la portada) ----------
export function status() {
  const d = gateway.status();
  const kindState = (kind) => {
    let lastOk = 0;
    for (const p of grid.fixed) { const e = kind === 'marine' ? gateway.peek('marine', seaPointFor(p)) : gateway.peek('weather', p); if (e?.hasData && e.fetchedAt > lastOk) lastOk = e.fetchedAt; }
    const chain = d.chains[kind].map((id) => d.providers[id]);
    const allDown = chain.length && chain.every((p) => p.breaker.state === 'open');
    const lastErr = chain.map((p) => p.breaker.lastError).filter(Boolean)[0] || null;
    return {
      lastOk: lastOk || null, lastError: allDown || !lastOk ? lastErr : null,
      refreshMin: kind === 'marine' ? config.marineRefreshMin : config.weatherRefreshMin,
      provider: chain.map((p) => p.label).join(' → ') || 'ninguno',
    };
  };
  return {
    demo: config.demo,
    sources: {
      marine: kindState('marine'),
      weather: kindState('weather'),
      warnings: { ...warn.meta, refreshMin: config.warningsRefreshMin, provider: 'AEMET Meteoalerta (RSS)', count: warn.list.length },
    },
    data: d,
    grid: { fixedLocations: grid.fixed.length, dynamicLocations: grid.dyn.size, newZonesToday: grid.dynDay.n },
    schedule: { ...scheduleInfo(), runs: grid.runs || [] },
    copernicusRuns: lastCopernicus,
    memoryMB: Math.round(process.memoryUsage().rss / 1048576),
    heapMB: Math.round(process.memoryUsage().heapUsed / 1048576),
    heapTotalMB: Math.round(process.memoryUsage().heapTotal / 1048576),
    externalMB: Math.round(process.memoryUsage().external / 1048576),
    uptimeS: Math.round(process.uptime()),
    catalogSize: catalog.length,
    searchCatalogSize: allPlaces.length,
    serverTime: Date.now(),
  };
}

// ---------- diagnóstico en vivo de cada proveedor ----------
// Pide a cada proveedor activo UN punto real (Cofete y su municipio, Pájara) directamente, sin caché, y devuelve si
// respondió, cuánto tardó, el error si lo hubo y una muestra de los valores de la hora actual. No expone claves.
// Se ejecuta como mucho una vez cada 10 minutos (el resultado se reutiliza) para no gastar cupos.
let diag = { at: 0, running: null, result: null };
export async function diagnose() {
  if (diag.result && Date.now() - diag.at < 10 * 60000) return { ...diag.result, cachedSecondsAgo: Math.round((Date.now() - diag.at) / 1000) };
  if (diag.running) return diag.running;
  diag.running = (async () => {
    const pt = { lat: 28.1053, lon: -14.4848, muniCode: '35017', tz: 'Atlantic/Canary' }; // costa de Cofete (Pájara)
    const nowS = Date.now() / 1000;
    // valores de la hora actual (como la ficha: si una variable va cada 3 h, su último paso de las 3 h anteriores)
    const pick = (r) => {
      const past = (r?.series || []).filter((x) => x.t <= nowS && nowS - x.t < 3 * 3600);
      if (!past.length) return null;
      const now = { ...past[past.length - 1] };
      for (let k = past.length - 2; k >= 0; k--) for (const [key, v] of Object.entries(past[k])) if (now[key] == null && v != null) now[key] = v;
      return now;
    };
    const out = {};
    for (const p of gateway.providers.values()) {
      const t0 = Date.now();
      try {
        // por la misma cola que el resto: nunca dos lecturas de Copernicus a la vez (memoria)
        const res = await p.gate.run(() => p.fetch(p.kinds[0], [pt]), true);
        const r = res[0];
        out[p.id] = { ok: !!r?.hasData, kind: p.kinds[0], ms: Date.now() - t0, gridLat: r?.gridLat ?? null, gridLon: r?.gridLon ?? null, hours: r?.series?.length || 0, now: pick(r) };
      } catch (e) {
        out[p.id] = { ok: false, kind: p.kinds[0], ms: Date.now() - t0, error: e.message, errorKind: e.kind || null };
      }
    }
    diag = { at: Date.now(), running: null, result: { checkedAt: new Date().toISOString(), point: 'Cofete (Pájara, Fuerteventura)', providers: out } };
    return diag.result;
  })().catch((e) => { diag.running = null; throw e; });
  return diag.running;
}

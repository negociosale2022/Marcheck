// MARCHECK — interfaz. Una sola aplicación con cuatro modalidades: playa, surf, pesca y buceo.
import { parseCoords, inSpain, sameArea, norm, distKm } from './search.js';
import { fishingBox } from './fishing.js';
import { warningState, assess, LEVEL, surfSizeLabel, windLabel, gustLabel, seaLabel, waterLabel, airLabel, rainLabel, periodLabel, currentLabel, dirShort, dirName, fmt, tides, windRelative } from './assess.js';

const $ = (s) => document.querySelector(s);
// Tipografías: se activan cuando ya ha cargado la página (sin bloquear y sin código en línea en el HTML)
{ const wf = document.getElementById('webfonts'); if (wf) { if (wf.sheet) wf.media = 'all'; else wf.addEventListener('load', () => { wf.media = 'all'; }); } }
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

const ICON = {
  playa: '<svg viewBox="0 0 64 64" fill="none" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M14 30a18 18 0 0 1 36 0z" fill="#ffb02e" stroke="#e08a00"/><path d="M32 30v22" stroke="#7a5a2a"/><path d="M6 56c5-4 10-4 15 0s10 4 15 0 10-4 15 0 6 2 8 1" stroke="#1d7fc7"/></svg>',
  surf: '<svg viewBox="0 0 64 64" fill="none" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 46c8-20 26-34 46-30-12 2-18 10-16 18 2 7 10 8 18 5-6 9-18 13-30 12S8 50 6 46z" fill="#cfe8fb" stroke="#1d7fc7"/><path d="M6 56c6-3 12-3 18 0s12 3 18 0 12-3 16 0" stroke="#0a4a7f"/></svg>',
  pesca: '<svg viewBox="0 0 64 64" fill="none" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M10 32c8-12 26-14 38 0-12 14-30 12-38 0z" fill="#9ed6c4" stroke="#14866d"/><path d="M48 32l10-8v16z" fill="#9ed6c4" stroke="#14866d"/><circle cx="20" cy="30" r="2.5" fill="#10223a" stroke="none"/></svg>',
  buceo: '<svg viewBox="0 0 64 64" fill="none" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="20" width="40" height="22" rx="10" fill="#d9ecff" stroke="#0a4a7f"/><path d="M28 20v22" stroke="#0a4a7f"/><path d="M52 14v26a8 8 0 0 1-8 8h-6" stroke="#ff7a1a"/></svg>',
};

const MODES = {
  playa: { name: 'PLAYA', desc: 'Bañarte, tomar el sol o pasar el día', metrics: ['water', 'air', 'wind', 'gust', 'waves', 'rain'], tide: 'relevant' },
  surf: { name: 'SURF', desc: 'Tamaño de las olas, periodo y viento', metrics: ['waves', 'period', 'swellDir', 'wind', 'gust', 'water'], tide: 'relevant' },
  pesca: { name: 'PESCA', desc: 'Viento, oleaje, mareas y corrientes', metrics: ['wind', 'waves', 'current', 'water', 'gust', 'rain'], tide: 'always' },
  buceo: { name: 'BUCEO', desc: 'Corrientes, oleaje y temperatura del agua', metrics: ['visibility', 'current', 'waves', 'wind', 'water', 'gust'], tide: 'relevant' },
};

// Zonas para filtrar los lugares destacados (por comunidad autónoma).
const ZONES = [
  { name: 'Toda España', c: null },
  { name: 'Galicia', c: ['Galicia'] },
  { name: 'Cantábrico', c: ['Principado de Asturias', 'Cantabria', 'País Vasco'] },
  { name: 'Mediterráneo', c: ['Cataluña', 'Comunitat Valenciana', 'Región de Murcia'] },
  { name: 'Andalucía', c: ['Andalucía'] },
  { name: 'Baleares', c: ['Illes Balears'] },
  { name: 'Canarias', c: ['Canarias'] },
  { name: 'Ceuta y Melilla', c: ['Ceuta', 'Melilla'] },
];

const LV_COLOR = { good: '#1f9d55', fair: '#e08a00', poor: '#d63a2f', none: '#8a97a6' };
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } };

// Capa de datos: siempre el servidor de MARCHECK (todas las consultas a proveedores las hace él).
// La versión HTML de un solo archivo define window.MARCHECK_SERVER con la dirección de la web publicada.
const BASE = String(window.MARCHECK_SERVER || '').replace(/\/+$/, '');
const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString();
// Todas las respuestas pasan por aquí: si el servidor no responde, o responde con algo que no es JSON (p. ej. la
// página «502 Bad Gateway» de Render mientras se reinicia), se convierte en un aviso claro que se reintenta solo,
// en lugar de un error de JavaScript.
async function getApi(path) {
  let r;
  try { r = await fetch(BASE + path); } catch {
    return { ok: false, status: 0, body: { unavailable: true, retry: true, reason: navigator.onLine === false ? 'Sin conexión a internet.' : 'No se ha podido contactar con el servidor de MARCHECK.' } };
  }
  const off = r.headers.get('X-Marcheck-Offline');
  if (!/json/i.test(r.headers.get('content-type') || '')) {
    return { ok: false, status: r.status, body: { unavailable: true, retry: r.status >= 500 || r.status === 0, reason: r.status >= 500
      ? `El servidor de MARCHECK no está disponible en este momento (HTTP ${r.status}: se está iniciando o reiniciando).`
      : `Respuesta inesperada del servidor de MARCHECK (HTTP ${r.status}).` } };
  }
  let body;
  try { body = await r.json(); } catch { return { ok: false, status: r.status, body: { unavailable: true, retry: true, reason: 'La respuesta del servidor de MARCHECK llegó incompleta.' } }; }
  if (!r.ok && body && !body.reason && body.error) body.reason = body.error;
  return { ok: r.ok, status: r.status, body: { ...body, offline: off === '1', slowCopy: off === 'slow', retry: !!(body.retry || body.retryInS || (r.status >= 500 && r.status !== 503 && !body.unavailable)) } };
}
const api = {
  places: async () => { const r = await getApi('/api/places'); if (!r.ok || !Array.isArray(r.body.places)) throw Object.assign(new Error(r.body.reason || 'sin datos'), { reason: r.body.reason }); return r.body; },
  beach: (id) => getApi('/api/beach/' + encodeURIComponent(id)),
  point: (lat, lon, meta) => getApi('/api/point?' + qs({ lat: lat.toFixed(5), lon: lon.toFixed(5), ...(meta ? { name: meta.name, muni: meta.muni, prov: meta.prov, ccaa: meta.ccaa, type: meta.type, src: meta.src } : {}) })),
  search: async (q, f) => { const r = await getApi('/api/search?' + qs({ q, ...f })); if (!r.ok) throw new Error(r.body.reason); return r.body; },
  filters: async () => { const r = await getApi('/api/filters'); if (!r.ok) throw new Error(r.body.reason); return r.body; },
  nearby: async (lat, lon) => { const r = await getApi('/api/nearby?' + qs({ lat, lon })); if (!r.ok) throw new Error(r.body.reason); return r.body.results; },
};
let placesState = 'loading', placesError = '', placesRetry = null;

let mode = MODES[location.hash.slice(1)] ? location.hash.slice(1) : store('mc-mode') || 'playa';
let places = [];
let zone = 0, showAll = false;
let openId = null, openPoint = null, notFoundOpen = null;

// ---------------- Modalidades ----------------
$('#mode-seg').innerHTML = Object.entries(MODES).map(([id, m]) => `<button data-mode="${id}" aria-pressed="false">${ICON[id]}<span><b>${m.name}</b><small>${m.desc}</small></span></button>`).join('');
$('#mode-tab').innerHTML = Object.entries(MODES).map(([id, m]) => `<button data-mode="${id}" aria-pressed="false">${ICON[id]}<span>${m.name.charAt(0) + m.name.slice(1).toLowerCase()}</span></button>`).join('');
for (const nav of ['#mode-seg', '#mode-tab']) $(nav).addEventListener('click', (e) => { const b = e.target.closest('[data-mode]'); if (b) setMode(b.dataset.mode); });
$('#close').addEventListener('click', () => closePanel());
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#panel').hidden) closePanel(); });
window.addEventListener('hashchange', () => { const h = location.hash.slice(1); if (MODES[h] && h !== mode) setMode(h); });

function setMode(m) {
  mode = m; store('mc-mode', m);
  if (location.hash !== '#' + m) history.replaceState(history.state, '', '#' + m);
  document.querySelectorAll('#mode-seg button, #mode-tab button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === m)));
  renderLegend();
  renderFeatured();
  if (openId) openPlace(openId, true);
  else if (openPoint) openSea(openPoint.lat, openPoint.lng, true);
  else if (notFoundOpen) renderNotFound(notFoundOpen.q);
}

function renderLegend() {
  const t = { playa: ['Agradable', 'Con inconvenientes', 'Poco agradable'], surf: ['Buen surf', 'Regular', 'Malo o peligroso'], pesca: ['Tranquilo', 'Con precaución', 'Difícil'], buceo: ['Tranquilo', 'Con precaución', 'Difícil'] }[mode];
  $('#legend').innerHTML = `<span><i style="background:${LV_COLOR.good}"></i>${t[0]}</span><span><i style="background:${LV_COLOR.fair}"></i>${t[1]}</span><span><i style="background:${LV_COLOR.poor}"></i>${t[2]}</span><span><i style="background:${LV_COLOR.none}"></i>Sin datos</span>`;
}

// ---------------- Lugares destacados (tarjetas con el color de la valoración) ----------------
$('#zones').innerHTML = ZONES.map((z, i) => `<button data-z="${i}" aria-pressed="${i === 0}">${z.name}</button>`).join('');
$('#zones').addEventListener('click', (e) => {
  const b = e.target.closest('[data-z]'); if (!b) return;
  zone = +b.dataset.z; showAll = false;
  document.querySelectorAll('#zones button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  renderFeatured();
});
$('#featured').addEventListener('click', (e) => {
  if (e.target.closest('#show-all')) { showAll = true; return renderFeatured(); }
  const b = e.target.closest('[data-id]'); if (b) openPlace(b.dataset.id);
});

function keyFigure(p) {
  const n = p.now || {};
  const f = (v, d, u) => (isNum(v) ? `${fmt(v, d)} ${u}` : '—');
  if (mode === 'playa') return [['Agua', f(n.sst, 0, '°C')], ['Viento', f(n.wind, 0, 'km/h')], ['Olas', f(n.waveHeight, 1, 'm')]];
  if (mode === 'surf') return [['Olas', f(n.waveHeight, 1, 'm')], ['Periodo', f(n.wavePeriod, 0, 's')], ['Viento', f(n.wind, 0, 'km/h')]];
  if (mode === 'pesca') return [['Viento', f(n.wind, 0, 'km/h')], ['Olas', f(n.waveHeight, 1, 'm')], ['Corriente', f(n.curVel, 1, 'km/h')]];
  return [['Olas', f(n.waveHeight, 1, 'm')], ['Corriente', f(n.curVel, 1, 'km/h')], ['Agua', f(n.sst, 0, '°C')]];
}

function renderFeatured() {
  const z = ZONES[zone];
  const all = places.filter((p) => !z.c || z.c.includes(p.ccaa || p.region));
  const list = showAll ? all : all.slice(0, 12);
  $('#featured').innerHTML = list.map((p) => {
    const a = assess(mode, p.now, p.warnings, p);
    return `<button class="fcard lv-${a.level}" data-id="${esc(p.id)}"><span class="dot" style="background:${LV_COLOR[a.level]}"></span>
      <span class="fname">${esc(p.name)}</span><span class="fplace">${esc([p.muni, p.island && p.island !== p.muni ? p.island : '', p.prov].filter(Boolean).join(' · '))}</span>
      <span class="ftitle">${esc(a.title)}</span>
      <span class="ffig">${keyFigure(p).map(([k, v]) => `<span><small>${k}</small>${esc(v)}</span>`).join('')}</span></button>`;
  }).join('') + (all.length > list.length ? `<button id="show-all" class="show-all">Ver los ${all.length} lugares destacados</button>` : '')
    || (placesState === 'loading' ? '<p class="muted">Cargando los lugares destacados…</p>'
      : placesState === 'error' ? `<p class="muted">No se han podido cargar los lugares destacados: ${esc(placesError)} Se reintentará automáticamente. El buscador sigue funcionando.</p>`
      : '<p class="muted">No hay lugares destacados en esta zona. Usa el buscador para encontrar cualquier playa.</p>');
}

async function loadPlaces() {
  try {
    const j = await api.places();
    places = j.places; placesState = 'ok'; clearTimeout(placesRetry);
    document.body.classList.toggle('demo', !!j.status.demo);
    $('#demo-banner').hidden = !j.status.demo;
    // la ficha a pantalla completa empieza debajo del aviso de demostración
    document.documentElement.style.setProperty('--banner-h', j.status.demo ? $('#demo-banner').offsetHeight + 'px' : '0px');
    const w = j.status.sources?.weather?.lastOk;
    const err = j.status.sources?.weather?.lastError || j.status.sources?.marine?.lastError;
    const sc = j.status.schedule;
    const plan = sc ? ` Se actualiza a las ${sc.hours.map((h) => String(h).padStart(2, '0') + ':00').join(' y ')}; próxima actualización a las ${sc.nextLabel}.` : '';
    $('#home-status').textContent = w
      ? `Datos de las ${new Date(w).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })} (${timeAgo(w)})${err ? '; los proveedores no responden ahora mismo: se muestran los últimos datos válidos y se reintenta automáticamente' : ''}.${plan} Previsiones de modelo, no mediciones.`
      : err ? `Datos temporalmente no disponibles: ningún proveedor de datos responde ahora mismo. El servidor lo reintenta automáticamente.${plan}` : `Obteniendo los primeros datos… (se completa solo en unos minutos)${plan}`;
    // La web se pone al día sola: poco después de cada actualización programada y, mientras falten datos, cada 3 min
    clearTimeout(placesRetry);
    const incomplete = !w || places.some((p) => !p.now);
    const untilNext = sc ? sc.nextSlot - Date.now() + 8 * 60000 : 30 * 60000;
    placesRetry = setTimeout(loadPlaces, Math.max(60000, incomplete ? Math.min(untilNext, 3 * 60000) : untilNext));
    renderFeatured();
  } catch (e) {
    // Sin datos del servidor (reiniciándose, despertando o sin conexión): se explica y se reintenta solo
    placesState = places.length ? 'ok' : 'error'; placesError = e.reason || 'el servidor no responde.';
    $('#home-status').textContent = `${e.reason || 'No se pudo conectar con el servidor de MARCHECK.'} Reintentando automáticamente…`;
    renderFeatured();
    clearTimeout(placesRetry); placesRetry = setTimeout(loadPlaces, 20000);
  }
}

// ---------------- Buscador ----------------
// 1) Catálogo de MARCHECK (instantáneo). 2) Búsqueda en vivo en OpenStreetMap (Photon), para lo que no esté en el catálogo.
const TRUST = { verificada: ['Verificada', 'Confirmada por dos fuentes independientes o por el listado oficial de AEMET'], abierta: ['Una sola fuente', 'Aparece en una sola fuente (IGN u OpenStreetMap), sin contrastar'], revisar: ['Por comprobar', 'Este lugar necesita comprobación'] };
const TYPE_NAME = { playa: 'Playa', cala: 'Cala', puerto: 'Puerto', buceo: 'Punto de buceo', 'zona-bano': 'Zona de baño', punto: 'Zona de mar', localidad: 'Localidad' };
let filt = { ccaa: '', prov: '', island: '' };
let filterData = null, lastQ = '', osmCtl = null, searchTimer = null, current = { local: [], osm: [] };

const PHOTON = 'https://photon.komoot.io/api/';
async function photon(q, tags, signal, limit = 12) {
  const p = new URLSearchParams({ q, limit: String(limit), bbox: '-18.6,27.4,4.6,44.2' });
  for (const t of tags) p.append('osm_tag', t);
  const r = await fetch(PHOTON + '?' + p, { signal });
  if (!r.ok) throw new Error('Photon ' + r.status);
  const j = await r.json();
  return (j.features || []).filter((f) => f.properties?.countrycode === 'ES' && f.properties?.name).map((f) => {
    const pr = f.properties, [lon, lat] = f.geometry.coordinates;
    const type = pr.osm_value === 'marina' || pr.osm_key === 'landuse' ? 'puerto' : pr.osm_value === 'bay' ? 'cala' : pr.osm_value === 'bathing_place' ? 'zona-bano' : pr.osm_key === 'place' || pr.osm_key === 'boundary' ? 'lugar' : 'playa';
    return { id: `osm-live-${(pr.osm_type || 'x').toLowerCase()}${pr.osm_id}`, name: pr.name, alt: [], muni: pr.city || pr.town || pr.village || pr.locality || pr.district || '', prov: pr.county || '', ccaa: pr.state || '', island: '', lat, lon, type, src: 'osm-live', extent: pr.extent };
  });
}
const BEACH_TAGS = ['natural:beach', 'natural:bay', 'leisure:bathing_place', 'leisure:marina', 'landuse:harbour'];

function osmFiltered(list) {
  return list.filter((e) => (!filt.ccaa || sameArea(e.ccaa, filt.ccaa)) && (!filt.prov || sameArea(e.prov, filt.prov)) && !filt.island);
}

function resultItem(e, i) {
  const where = [e.muni, e.island && e.island !== e.muni ? e.island : '', e.prov].filter(Boolean).join(' · ') || e.ccaa || 'Ubicación sin municipio registrado';
  const alt = e.alt?.length ? `<small class="alt">También: ${esc(e.alt.slice(0, 3).join(', '))}</small>` : '';
  const tr = e.src === 'osm-live' || e.type === 'localidad' ? null : TRUST[e.status || 'abierta'];
  return `<li><button data-i="${i}" role="option"><span class="rname">${esc(e.name)}</span><span class="rtype">${esc(TYPE_NAME[e.type] || '')}</span><small>${esc(where)}${tr ? ` · <span class="trust t-${esc(e.status || 'abierta')}">${tr[0]}</span>` : ''}</small>${alt}</button></li>`;
}

function renderResults(q, osmState) {
  const ul = $('#results');
  const { local, osm } = current;
  const locs = current.locs || [];
  const extra = osm.filter((o) => !local.some((l) => norm(l.name) === norm(o.name) && distKm(l.lat, l.lon, o.lat, o.lon) < 1.5));
  const items = [...local, ...extra, ...locs];
  current.items = items;
  let h = local.length && local[0].approx ? `<li class="rhead">No hay ningún lugar llamado exactamente «${esc(q)}» en el catálogo. Coincidencias aproximadas:</li>` : '';
  h += local.map((e, i) => resultItem(e, i)).join('');
  if (extra.length) h += `<li class="rhead">${local.length ? 'Más resultados' : 'Resultados'} en OpenStreetMap</li>` + extra.map((e, i) => resultItem(e, local.length + i)).join('');
  if (locs.length) h += `<li class="rhead">Localidades y zonas costeras</li>` + locs.map((e, i) => resultItem(e, local.length + extra.length + i)).join('');
  if (osmState === 'loading') h += '<li class="rnote">Buscando también en OpenStreetMap…</li>';
  if (osmState === 'error') h += '<li class="rnote">La búsqueda en OpenStreetMap no responde ahora mismo. Se muestran solo los resultados del catálogo.</li>';
  if (filt.island && osmState === 'done') h += '<li class="rnote">Con el filtro de isla solo se muestran lugares del catálogo: los resultados en vivo de OpenStreetMap no indican la isla.</li>';
  if (!items.length && osmState !== 'loading') h += `<li class="rnote">No hemos encontrado «${esc(q)}»${filt.ccaa || filt.prov || filt.island ? ' con los filtros elegidos' : ''} en el catálogo de MARCHECK ni en OpenStreetMap.</li>`;
  h += `<li><button class="notfound" data-nf="1">¿No encuentras tu playa? <small>Busca por municipio o coordenadas</small></button></li>`;
  ul.innerHTML = h;
  ul.hidden = false;
  document.body.classList.add('searching'); // las sugerencias quedan por encima de la ficha abierta
}
function hideResults() { $('#results').hidden = true; document.body.classList.remove('searching'); }

async function doSearch() {
  const q = $('#q').value.trim();
  lastQ = q;
  if (osmCtl) osmCtl.abort();
  if (norm(q).length < 2) { hideResults(); return; }
  try { const j = await api.search(q, filt); current = { local: j.results, locs: j.localities || [], osm: [] }; } catch { current = { local: [], locs: [], osm: [] }; }
  if (q !== lastQ) return;
  if (norm(q).length < 3) return renderResults(q, 'skip');
  renderResults(q, 'loading');
  osmCtl = new AbortController();
  try {
    const osm = osmFiltered(await photon(q, BEACH_TAGS, osmCtl.signal));
    if (q !== lastQ) return;
    current.osm = osm;
    renderResults(q, 'done');
  } catch (e) { if (e.name !== 'AbortError' && q === lastQ) renderResults(q, 'error'); }
}

$('#q').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(doSearch, 250); });
$('#q').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && current.items?.length) { e.preventDefault(); pick(current.items[0]); }
  if (e.key === 'ArrowDown') { e.preventDefault(); $('#results button')?.focus(); }
});
$('#results').addEventListener('keydown', (e) => {
  const bs = [...document.querySelectorAll('#results button')], i = bs.indexOf(document.activeElement);
  if (e.key === 'ArrowDown' && i < bs.length - 1) { e.preventDefault(); bs[i + 1].focus(); }
  if (e.key === 'ArrowUp') { e.preventDefault(); (i > 0 ? bs[i - 1] : $('#q')).focus(); }
  if (e.key === 'Escape') { hideResults(); $('#q').focus(); }
});
$('#results').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.nf) { hideResults(); return renderNotFound($('#q').value.trim()); }
  pick(current.items[+b.dataset.i]);
});
document.addEventListener('click', (e) => { if (!e.target.closest('.search')) hideResults(); });

function pick(e) {
  hideResults(); $('#q').blur();
  if (e.type === 'localidad') return showTown({ name: e.name, prov: e.prov, ccaa: e.ccaa, where: [e.muni !== e.name ? e.muni : '', e.island, e.prov].filter(Boolean).join(' · '), lat: e.lat, lon: e.lon });
  if (e.src === 'osm-live') openSea(e.lat, e.lon, false, e);
  else openPlace(e.id);
}

// Filtros por comunidad autónoma, provincia e isla
async function initFilters() {
  try { filterData = await api.filters(); } catch { return; }
  const sel = (id, opts, label) => { $(id).innerHTML = `<option value="">${label}</option>` + opts.map((o) => `<option>${esc(o)}</option>`).join(''); };
  const refresh = () => {
    sel('#f-ccaa', filterData.ccaa, 'Todas las comunidades'); $('#f-ccaa').value = filt.ccaa;
    const provs = filt.ccaa ? filterData.prov[filt.ccaa] || [] : [...new Set(Object.values(filterData.prov).flat())].sort((a, b) => a.localeCompare(b, 'es'));
    sel('#f-prov', provs, 'Todas las provincias'); $('#f-prov').value = filt.prov;
    const isl = filt.prov ? filterData.islands[filt.prov] || [] : [...new Set(Object.entries(filterData.islands).filter(([p]) => !filt.ccaa || (filterData.prov[filt.ccaa] || []).includes(p)).flatMap(([, v]) => v))].sort((a, b) => a.localeCompare(b, 'es'));
    sel('#f-island', isl, isl.length ? 'Todas las islas' : 'Sin islas'); $('#f-island').value = filt.island; $('#f-island').disabled = !isl.length;
    const n = [filt.ccaa, filt.prov, filt.island].filter(Boolean).length;
    $('#f-toggle').textContent = n ? `Filtros (${n})` : 'Filtros';
  };
  refresh();
  $('#f-ccaa').onchange = () => { filt = { ccaa: $('#f-ccaa').value, prov: '', island: '' }; refresh(); doSearch(); };
  $('#f-prov').onchange = () => { filt.prov = $('#f-prov').value; filt.island = ''; refresh(); doSearch(); };
  $('#f-island').onchange = () => { filt.island = $('#f-island').value; refresh(); doSearch(); };
  $('#f-clear').onclick = () => { filt = { ccaa: '', prov: '', island: '' }; refresh(); doSearch(); };
}
$('#f-toggle').addEventListener('click', () => { const r = $('#filters'); r.hidden = !r.hidden; $('#f-toggle').setAttribute('aria-expanded', String(!r.hidden)); });

// ---------------- ¿No encuentras tu playa? ----------------
function renderNotFound(q) {
  notFoundOpen = { q };
  openId = null; openPoint = null;
  const miss = q && current.items && !current.items.length;
  showPanel(`<div class="p-head"><h2>¿No encuentras tu playa?</h2><p>Busca la zona por municipio o por coordenadas.</p></div>
    ${miss ? `<div class="note warn">No hemos encontrado «${esc(q)}» en el catálogo de MARCHECK ni en OpenStreetMap. No creamos fichas de playas que no aparecen en las fuentes, pero puedes consultar la zona de mar más cercana.</div>` : ''}
    <h4>Por municipio o localidad</h4>
    <form id="nf-town" class="nf-row"><input id="nf-town-q" type="search" placeholder="Ej.: Llanes, Cadaqués, Tazacorte" value="" aria-label="Municipio o localidad" autocomplete="off"><button type="submit">Buscar</button></form>
    <ul id="nf-town-res" class="nf-list"></ul>
    <h4>Por coordenadas</h4>
    <form id="nf-coord" class="nf-row"><input id="nf-coord-q" placeholder="Ej.: 43.4623, -3.8012" aria-label="Coordenadas" autocomplete="off" inputmode="text"><button type="submit">Consultar</button></form>
    <p class="muted" style="font-size:13px;margin:6px 0 0">Admite grados decimales (43.4623, -3.8012) o grados, minutos y segundos (43°27'44"N 3°48'05"W).</p>
    <div id="nf-coord-res"></div>
`);
  $('#nf-town').onsubmit = async (ev) => {
    ev.preventDefault();
    const t = $('#nf-town-q').value.trim(); if (t.length < 2) return;
    const out = $('#nf-town-res'); out.innerHTML = '<li class="muted">Buscando…</li>';
    let res = [];
    try { res = await photon(t, ['place:city', 'place:town', 'place:village', 'place:hamlet', 'place:suburb', 'place:locality', 'place:island'], undefined, 8); } catch { /* sigue con el catálogo */ }
    const sj = await api.search(t, {}).catch(() => ({ results: [], localities: [] }));
    const local = (sj.results || []).filter((e) => norm(e.muni).startsWith(norm(t)));
    for (const l of sj.localities || []) res.unshift({ name: l.name, prov: l.island ? `${l.muni} · ${l.island}` : l.muni, ccaa: l.prov, lat: l.lat, lon: l.lon });
    const T = (name, prov, ccaa, lat, lon) => ({ name, prov, ccaa: prov === ccaa ? '' : ccaa, where: [prov, prov === ccaa ? '' : ccaa].filter(Boolean).join(' · '), lat, lon });
    const towns = res.map((r) => T(r.name, r.prov, r.ccaa, r.lat, r.lon));
    for (const e of local) if (!towns.some((x) => norm(x.name) === norm(e.muni))) towns.push(T(e.muni, e.prov, e.ccaa, e.lat, e.lon));
    out.innerHTML = towns.length ? towns.slice(0, 8).map((x, i) => `<li><button data-t="${i}">${esc(x.name)}<small>${esc(x.where)}</small></button></li>`).join('') : `<li class="muted">No encontramos «${esc(t)}». Prueba con el nombre oficial del municipio.</li>`;
    out.onclick = (e2) => { const b = e2.target.closest('[data-t]'); if (b) showTown(towns[+b.dataset.t]); };
  };
  $('#nf-coord').onsubmit = async (ev) => {
    ev.preventDefault();
    const c = parseCoords($('#nf-coord-q').value);
    const box = $('#nf-coord-res');
    if (!c) { box.innerHTML = '<div class="note err">No reconocemos esas coordenadas. Escribe latitud y longitud, por ejemplo 43.4623, -3.8012.</div>'; return; }
    if (!inSpain(c.lat, c.lon)) { box.innerHTML = '<div class="note err">Esas coordenadas están fuera de España. MARCHECK cubre la costa española, Baleares, Canarias, Ceuta y Melilla.</div>'; return; }
    openSea(c.lat, c.lon, false, { name: 'Coordenadas introducidas', muni: `${c.lat.toFixed(4)}, ${c.lon.toFixed(4)}`, type: 'punto', src: 'coords' });
  };
}

async function showTown(t) {
  const near = await api.nearby(t.lat, t.lon).catch(() => []);
  showPanel(`<div class="p-head"><h2>${esc(t.name)}</h2><p>${esc(t.where)}</p></div>
    <h4>Playas y calas registradas en la zona</h4>
    ${near.length ? `<ul class="nf-list">${near.map((e, i) => `<li><button data-n="${i}">${esc(e.name)}<small>${esc([e.muni, e.island, e.prov].filter(Boolean).join(' · '))} · a ${String(e.distKm).replace('.', ',')} km · <span class="trust t-${esc(e.status || 'abierta')}">${TRUST[e.status || 'abierta'][0]}</span></small></button></li>`).join('')}</ul>` : '<p class="muted">No hay playas registradas en el catálogo a menos de 12 km.</p>'}
    <h4>Zona de mar más cercana</h4>
    <p>Si tu playa no aparece, puedes consultar la previsión de la zona de mar más cercana a ${esc(t.name)}. Te diremos a qué distancia está el punto con datos.</p>
    <button class="btn-main" id="town-sea">Consultar el mar cerca de ${esc(t.name)}</button>`);
  $('.nf-list')?.addEventListener('click', (e) => { const b = e.target.closest('[data-n]'); if (b) { const p = near[+b.dataset.n]; openPlace(p.id); } });
  $('#town-sea').onclick = () => openSea(t.lat, t.lon, false, { name: `Mar cerca de ${t.name}`, muni: t.name, prov: t.prov, ccaa: t.ccaa, type: 'punto', src: 'town' });
}

// ---------------- Ficha ----------------
// PESCA: desde costa o desde embarcación (se recuerda en este navegador)
let fishFrom = (() => { try { return localStorage.getItem('mc:fishFrom') === 'barco' ? 'barco' : 'costa'; } catch { return 'costa'; } })();
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-fishfrom]'); if (!b) return;
  fishFrom = b.dataset.fishfrom;
  try { localStorage.setItem('mc:fishFrom', fishFrom); } catch {}
  const box = b.closest('.fish-info'); box.dataset.from = fishFrom;
  box.querySelectorAll('[data-fishfrom]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.fishfrom === fishFrom)));
});
function showPanel(html) {
  const wasOpen = !$('#panel').hidden;
  $('#panel').hidden = false; document.body.classList.add('panel-open'); $('#panel-body').innerHTML = html;
  if (!wasOpen) { $('#panel').scrollTop = 0; if (!history.state?.panel) history.pushState({ panel: true }, ''); }
}
// Cerrar la ficha: botón, tecla Escape o el botón «atrás» del móvil (historial del navegador)
function closePanel(fromHistory) {
  if ($('#panel').hidden) return;
  $('#panel').hidden = true; document.body.classList.remove('panel-open'); openId = null; openPoint = null; notFoundOpen = null;
  if (!fromHistory && history.state?.panel) history.back();
}
window.addEventListener('popstate', () => closePanel(true));

function resetSections() { openSecs.clear(); }
async function openPlace(id, quiet) {
  if (!quiet) { resetSections(); retries = 0; clearTimeout(retryTimer); }
  openId = id; openPoint = null;
  if (!quiet) showPanel('<p class="loading">Cargando…</p>');
  try {
    const { ok, body } = await api.beach(id);
    if (openId !== id) return;
    const v = ok ? body : { ...body, unavailable: true };
    if (openId !== id) return;
    if (v.unavailable) { showPanel(unavailable(v.error || v.reason, v.serverError, v.retry)); return scheduleRetry(v, () => openId === id && openPlace(id, true)); }
    retries = 0;
    showPanel(render(v));
  } catch (e) { console.error(e); if (openId === id) showPanel(unavailable('No se pudo mostrar este lugar por un error de la aplicación. Recarga la página.')); }
}

async function openSea(lat, lng, quiet, meta) {
  if (!quiet) { resetSections(); retries = 0; clearTimeout(retryTimer); }
  if (quiet && openPoint) meta = openPoint.meta;
  openPoint = { lat, lng, meta }; openId = null;
  if (!quiet) showPanel('<p class="loading">Consultando la previsión de esta zona…</p>');
  try {
    const { ok, body } = await api.point(lat, lng, meta);
    if (!openPoint || openPoint.lat !== lat) return;
    const v = ok ? body : { ...body, unavailable: true };
    if (!openPoint || openPoint.lat !== lat) return;
    if (v.unavailable) { showPanel(unavailable(v.error || v.reason, v.serverError, v.retry)); return scheduleRetry(v, () => openPoint && openPoint.lat === lat && openSea(lat, lng, true)); }
    retries = 0;
    showPanel(render(v));
  } catch (e) { console.error(e); showPanel(unavailable('No se pudo mostrar esta zona por un error de la aplicación. Recarga la página.')); }
}

function unavailable(msg, detail, retrying) {
  return `<div class="p-head"><h2>Sin datos</h2></div><div class="verdict lv-none"><h3><span class="dot"></span>${esc(msg || 'Datos temporalmente no disponibles')}</h3>${detail ? `<p class="fine">Estado de los proveedores: ${esc(detail)}</p>` : ''}<p class="fine">No mostramos datos inventados. ${retrying && retries < MAX_RETRIES ? 'Lo intentamos de nuevo automáticamente en unos segundos.' : 'Vuelve a intentarlo en unos minutos.'}</p></div>`;
}
// Reintento automático y espaciado mientras la ficha sigue abierta (servidor arrancando o primeros datos en camino)
let retries = 0, retryTimer = null;
const MAX_RETRIES = 8;
function scheduleRetry(v, fn) {
  clearTimeout(retryTimer);
  if (!v.retry || retries >= MAX_RETRIES) return;
  const wait = Math.min(60, (v.retryInS || 10) * 1.5 ** retries) * 1000;
  retries++;
  retryTimer = setTimeout(fn, wait);
}

const tFmt = (t, tz, o) => new Intl.DateTimeFormat('es-ES', { timeZone: tz || 'Europe/Madrid', ...o }).format(new Date(t * 1000));
function timeAgo(ms) {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'hace un momento';
  if (m < 60) return `hace ${m} min`;
  const h = Math.floor(m / 60);
  return h < 48 ? `hace ${h} h` : `hace ${Math.floor(h / 24)} días`;
}

function metric(key, n, v, m = mode) {
  const I = (d) => `<svg viewBox="0 0 24 24">${d}</svg>`;
  const ic = {
    water: I('<path d="M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z"/>'),
    air: I('<path d="M14 14V5a2 2 0 0 0-4 0v9a4 4 0 1 0 4 0z"/>'),
    wind: I('<path d="M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h8"/>'),
    waves: I('<path d="M2 12c3-3 6-3 9 0s6 3 9 0M2 18c3-3 6-3 9 0s6 3 9 0"/>'),
    rain: I('<path d="M7 15a4 4 0 0 1 0-8 6 6 0 0 1 11 2 3 3 0 0 1 0 6zM9 19l-1 2M13 19l-1 2M17 19l-1 2"/>'),
    current: I('<path d="M4 8h13l-3-3M20 16H7l3 3"/>'),
    eye: I('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
    period: I('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
    dir: I('<path d="M12 3l4 18-4-4-4 4z"/>'),
  };
  const card = (o) => o;
  const na = (label, icon, text) => ({ label, icon, na: true, text: text || 'Sin datos disponibles' });
  switch (key) {
    case 'water': { const l = waterLabel(n.sst); return l ? card({ label: 'Temperatura del agua', icon: ic.water, value: fmt(n.sst, 0), unit: '°C', ...l }) : na('Temperatura del agua', ic.water); }
    case 'air': { const l = airLabel(n.airTemp); return l ? card({ label: 'Temperatura ambiente', icon: ic.air, value: fmt(n.airTemp, 0), unit: '°C', ...l }) : na('Temperatura ambiente', ic.air); }
    case 'wind': {
      const l = windLabel(n.wind); if (!l) return na('Viento', ic.wind);
      const rel = windRelative(n.windDir, v.facing);
      const relTxt = rel === 'offshore' ? ' Terral (de tierra al mar).' : rel === 'onshore' ? ' Viene del mar.' : '';
      return { label: 'Viento', icon: ic.wind, value: Math.round(n.wind), unit: 'km/h', ...l, hint: `Del ${dirName(n.windDir) || '—'}.${relTxt} ${l.hint}` };
    }
    case 'gust': { const l = gustLabel(n.gust); return l ? { label: 'Rachas', icon: ic.wind, value: Math.round(n.gust), unit: 'km/h', ...l } : na('Rachas', ic.wind); }
    case 'waves': { const l = m === 'surf' ? surfSizeLabel(n.waveHeight) : seaLabel(n.waveHeight); return l ? { label: m === 'playa' ? 'Estado del mar' : 'Altura de las olas', icon: ic.waves, value: fmt(n.waveHeight, 1), unit: 'm', ...l } : na('Oleaje', ic.waves, v.noMarine || v.onLand || v.grid?.marineRejectedKm ? 'Sin datos de mar para este lugar' : null); }
    case 'rain': { const l = rainLabel(n.precipProb); return l ? { label: 'Probabilidad de lluvia', icon: ic.rain, value: Math.round(n.precipProb), unit: '%', ...l } : na('Probabilidad de lluvia', ic.rain, 'No disponible para esta hora'); }
    case 'period': { const l = periodLabel(n.wavePeriod); return l ? { label: 'Periodo', icon: ic.period, value: Math.round(n.wavePeriod), unit: 's', ...l } : na('Periodo', ic.period); }
    case 'swellDir': {
      const d = n.swellDir ?? n.waveDir; if (!isNum(d)) return na('Dirección del oleaje', ic.dir);
      const sh = isNum(n.swellHeight) ? ` Mar de fondo: ${fmt(n.swellHeight, 1)} m${isNum(n.swellPeriod) ? ` / ${Math.round(n.swellPeriod)} s` : ''}.` : '';
      return { label: 'Dirección del oleaje', icon: ic.dir, value: dirShort(d), unit: '', text: `OLAS DEL ${dirName(d).toUpperCase()}`, level: LEVEL.NONE, hint: `Llega desde el ${dirName(d)} (${Math.round(d)}°).${sh}` };
    }
    case 'current': { const l = currentLabel(n.curVel); return l ? { label: 'Corriente superficial', icon: ic.current, value: fmt(n.curVel, 1), unit: 'km/h', ...l, hint: `${l.hint} Hacia el ${dirName((n.curDir ?? 0)) || '—'}. Estimación de modelo.` } : na('Corriente', ic.current, 'Sin datos de corrientes para este punto'); }
    case 'visibility': return { label: 'Visibilidad submarina', icon: ic.eye, na: true, text: 'Sin datos fiables', hint: 'Ninguna fuente abierta ofrece hoy visibilidad submarina fiable punto a punto. Pregunta al centro de buceo local.' };
  }
  return null;
}

function cardHtml(c) {
  if (!c) return '';
  if (c.na) return `<div class="card na"><div class="lbl">${c.icon}${esc(c.label)}</div><div class="big">${esc(c.text)}</div>${c.hint ? `<div class="hint">${esc(c.hint)}</div>` : ''}</div>`;
  return `<div class="card ${c.level}"><div class="lbl">${c.icon}${esc(c.label)}</div><div class="big">${esc(c.value)}<small>${esc(c.unit)}</small></div><div class="word">${esc(c.text)}</div><div class="hint">${esc(c.hint)}</div></div>`;
}

// ---------------- Ficha: resumen + apartados desplegables ----------------
const SVG = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const SEC_ICON = {
  meteo: SVG('<path d="M7 17a4 4 0 0 1 0-8 6 6 0 0 1 11 2 3 3 0 0 1 0 6z"/><path d="M12 3v1M4.6 5.6l.7.7M19.4 5.6l-.7.7"/>'),
  playa: SVG('<path d="M4 12a8 8 0 0 1 16 0z"/><path d="M12 12v8M3 21c2-1.5 4-1.5 6 0s4 1.5 6 0 4-1.5 6 0"/>'),
  pesca: SVG('<path d="M3 12c3-4 8-5 12-3l4-3v12l-4-3c-4 2-9 1-12-3z"/><circle cx="8" cy="11" r=".6"/>'),
  surf: SVG('<path d="M2 16c2.5-6 8-10 15-10-3 2-4 5-2 8 1.5 2 4 2 7 1-4 4-14 5-20 1z"/>'),
  buceo: SVG('<rect x="3" y="8" width="18" height="8" rx="4"/><path d="M9 12h6"/>'),
  marea: SVG('<path d="M2 9c3-3 6-3 9 0s6 3 9 0M2 15c3-3 6-3 9 0s6 3 9 0M12 3v3M12 18v3"/>'),
  avisos: SVG('<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/>'),
  fuentes: SVG('<circle cx="12" cy="10" r="3"/><path d="M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11z"/>'),
};
const openSecs = new Set(); // apartados abiertos: se conservan al refrescar la ficha

function section(id, title, sub, body, badge) {
  const open = openSecs.has(id);
  return `<section class="acc${open ? ' open' : ''}" data-sec="${id}">
    <h3><button type="button" class="acc-head" aria-expanded="${open}" aria-controls="sec-${id}">
      <span class="acc-ic">${SEC_ICON[id.split('-')[0]] || ''}</span>
      <span class="acc-t">${esc(title)}${badge ? ` <em class="acc-badge">${esc(badge)}</em>` : ''}<small>${esc(sub)}</small></span>
      <span class="acc-chev" aria-hidden="true"></span>
    </button></h3>
    <div class="acc-body" id="sec-${id}" role="region"><div class="acc-in">${body}</div></div>
  </section>`;
}
document.addEventListener('click', (e) => {
  const go = e.target.closest('[data-goto]');
  if (go) {
    const sec = document.querySelector(`.acc[data-sec="${go.dataset.goto}"]`);
    if (sec && !sec.classList.contains('open')) sec.querySelector('.acc-head').click();
    sec?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }
  const b = e.target.closest('.acc-head'); if (!b) return;
  const sec = b.closest('.acc'), id = sec.dataset.sec, open = !sec.classList.contains('open');
  sec.classList.toggle('open', open); b.setAttribute('aria-expanded', String(open));
  if (open) openSecs.add(id); else openSecs.delete(id);
});

const verdictHtml = (a) => `<div class="verdict lv-${a.level}"><h3><span class="dot"></span>${esc(a.title)}</h3>${a.reasons.length ? `<ul>${a.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}<p class="fine">${esc(a.note)}</p></div>`;
const cardsHtml = (keys, n, v, m) => `<div class="cards">${keys.map((k) => cardHtml(metric(k, n, v, m))).join('')}</div>`;

function hourStrip(v, n, m, tz) {
  const next = (v.hours || []).filter((x) => x.t > n.t && (x.t - n.t) % 10800 === 0).slice(0, 8);
  if (!next.length) return '';
  return `<h4>Próximas horas</h4><div class="strip">${next.map((x) => {
    const aa = assess(m, x, [], v);
    const main = m === 'playa' || m === 'meteo' ? (isNum(x.airTemp) ? `${Math.round(x.airTemp)}°` : '—') : m === 'pesca' ? (isNum(x.wind) ? Math.round(x.wind) : '—') : (isNum(x.waveHeight) ? fmt(x.waveHeight, 1) : '—');
    const sub = m === 'playa' || m === 'meteo' ? (isNum(x.wind) ? `${Math.round(x.wind)} km/h` : '') : m === 'pesca' ? 'km/h' : 'm de ola';
    return `<div class="hour"><b>${tFmt(x.t, tz, { hour: '2-digit', minute: '2-digit' })}</b><span class="v">${esc(main)}</span><br>${esc(sub)}${m === 'meteo' ? '' : `<span class="d" style="background:${LV_COLOR[aa.level]}"></span>`}</div>`;
  }).join('')}</div>`;
}

// Tesela grande del resumen
function tile(label, value, unit, l, fallback) {
  if (!l) return `<div class="tile na"><span class="t-l">${esc(label)}</span><span class="t-v">—</span><span class="t-h">${esc(fallback || 'Sin datos')}</span></div>`;
  return `<div class="tile ${l.level}"><span class="t-l">${esc(label)}</span><span class="t-v">${esc(value)}<small>${esc(unit)}</small></span><span class="t-w">${esc(l.text)}</span><span class="t-h">${esc(l.hint)}</span></div>`;
}

function render(v) {
  const n = v.now;
  const M = MODES[mode];
  const tz = v.tz || 'Europe/Madrid';
  const g = v.grid || {};
  const f = v.freshness || {};
  const typeName = TYPE_NAME[v.type] || '';
  const srcName = v.status ? TRUST[v.status][0] : { 'osm-live': 'OpenStreetMap (búsqueda en vivo) · por comprobar', coords: 'Coordenadas introducidas', town: 'Zona cercana a un municipio' }[v.src] || '';
  // Municipio y provincia (e isla) cuando se conocen; si no, la descripción del lugar
  const mp = [v.muni, v.island && v.island !== v.muni ? v.island : '', v.prov].filter(Boolean);
  const where = mp.length >= 2 ? mp.join(' · ') : [v.place, v.place && v.region && v.place.endsWith(v.region) ? '' : v.region].filter(Boolean).join(' · ');
  const warns = v.warnings || [];
  const noSea = g.marineRejectedKm || v.noMarine || v.onLand;

  // ---- 1. Cabecera y resumen del estado del mar ----
  let h = `<header class="p-head"><h2>${esc(v.name)}</h2><p>${esc(where)}</p>${v.alt?.length ? `<p class="alt">También conocida como: ${esc(v.alt.slice(0, 4).join(', '))}</p>` : ''}<span class="chip">${esc(typeName)}</span>${srcName ? `<span class="chip soft t-${esc(v.status || '')}">${esc(srcName)}</span>` : ''}</header>`;

  const activeW = warns.filter((w) => warningState(w) === 'activo'), soonW = warns.filter((w) => warningState(w) === 'previsto');
  if (warns.length) {
    const pool = activeW.length ? activeW : soonW;
    const top = pool.find((w) => w.level === 'rojo') || pool.find((w) => w.level === 'naranja') || pool[0];
    const label = activeW.length ? (activeW.length === 1 ? 'Aviso oficial de AEMET en vigor' : `${activeW.length} avisos oficiales de AEMET en vigor`) : (soonW.length === 1 ? 'Aviso oficial de AEMET previsto' : `${soonW.length} avisos oficiales de AEMET previstos`);
    h += `<button type="button" class="warn-strip ${esc(top.level || 'amarillo')}${activeW.length ? '' : ' soon'}" data-goto="avisos"><b>${label}</b> · ${esc((top.level || '').toUpperCase())}${top.phenomenon ? ' · ' + esc(top.phenomenon) : ''}${activeW.length ? '' : ` · ${esc(whenTxt(top, tz))}`}<span>Ver detalles</span></button>`;
  }

  // Avisos breves sobre la procedencia (el detalle está en «Fuentes y precisión de los datos»)
  const flags = [];
  if (v.fallbackFrom) flags.push(`Datos de ${esc(v.name)}, el lugar más cercano (a ${fmt(v.fallbackFrom.km, 1)} km)`);
  if (g.marineRejectedKm) flags.push(`Sin datos de mar: el punto más cercano con datos está a ${fmt(g.marineRejectedKm, 0)} km`);
  else if (v.noMarine || v.onLand) flags.push('Sin datos de mar para este punto');
  else if (v.marineError && n) flags.push(f.marine?.lastAvailableAt ? `Datos del mar no disponibles ahora: los proveedores no responden (última previsión ${timeAgo(f.marine.lastAvailableAt)}, demasiado antigua)` : 'Datos del mar temporalmente no disponibles: los proveedores no responden');
  else if (g.marine?.km > 2) flags.push(`Datos del mar de un punto a ${fmt(g.marine.km, 1)} km`);
  for (const [k, name, maxH] of [['marine', 'mar', 6], ['weather', 'tiempo', 3]]) {
    const x = f[k]; if (!x) continue;
    const old = x.fetchedAt && Date.now() - x.fetchedAt > maxH * 3600000;
    if (x.sourceError && x.fetchedAt && x.stale) flags.push(`Los proveedores de ${name} no responden: se muestra la última previsión, obtenida ${timeAgo(x.fetchedAt)}`);
    else if ((x.stale || old) && x.fetchedAt) flags.push(`Datos de ${name} desactualizados (${timeAgo(x.fetchedAt)})`);
  }
  if (v.slowCopy) flags.unshift('La conexión va lenta: se muestra la última copia guardada en este dispositivo. Se actualizará sola');
  if (v.offline || !navigator.onLine) flags.unshift('Sin conexión: es la última copia guardada en este dispositivo');
  if (v.quotaNote) flags.push(esc(v.quotaNote));

  if (!n) {
    h += `<div class="sea-hero lv-none"><span class="sh-k">Estado del mar</span><span class="sh-v">Datos temporalmente no disponibles</span><span class="sh-h">Lo intentaremos de nuevo automáticamente.</span></div>`;
  } else {
    const sl = noSea ? null : seaLabel(n.waveHeight);
    const a = assess(mode, n, warns, v);
    const upd = f.marine?.fetchedAt || f.weather?.fetchedAt;
    h += `<div class="sea-hero lv-${sl ? sl.level : 'none'}">
      <span class="sh-k">Estado del mar</span>
      <span class="sh-v">${sl ? esc(sl.text.charAt(0) + sl.text.slice(1).toLowerCase()) : 'Sin datos del mar'}</span>
      <span class="sh-h">${sl ? esc(sl.hint) : 'No mostramos datos de mar que no correspondan a este lugar.'}</span>
      <span class="sh-mode lv-${a.level}"><span class="dot"></span>${esc(M.name)}: ${esc(a.title)}</span>
    </div>
    <div class="tiles">
      ${tile('Olas', fmt(n.waveHeight, 1), 'm', noSea ? null : seaLabel(n.waveHeight), noSea ? 'Sin datos del mar' : null)}
      ${tile('Viento', isNum(n.wind) ? Math.round(n.wind) : '', 'km/h', windLabel(n.wind) && { ...windLabel(n.wind), hint: `Del ${dirName(n.windDir) || '—'}. ${windLabel(n.wind).hint}` })}
      ${tile('Rachas', isNum(n.gust) ? Math.round(n.gust) : '', 'km/h', gustLabel(n.gust))}
      ${tile('Agua', fmt(n.sst, 0), '°C', noSea ? null : waterLabel(n.sst), noSea ? 'Sin datos del mar' : null)}
      ${tile('Ambiente', fmt(n.airTemp, 0), '°C', airLabel(n.airTemp))}
    </div>
    <p class="upd">Previsión para las <b>${tFmt(n.t, tz, { hour: '2-digit', minute: '2-digit' })}</b>${upd ? ` · actualizada ${timeAgo(upd)}` : ''} · Previsión de modelo, no es una medición.</p>`;
  }
  if (flags.length) h += `<ul class="flags">${flags.map((x) => `<li>${x}</li>`).join('')}</ul>`;

  // ---- 2. Apartados desplegables ----
  const td = n ? tides(v.hours, Date.now() / 1000) : null;
  const tideHtml = td ? `<div class="tide-row">${td.next.map((e) => `<div><b>${e.type}</b> ${tFmt(e.t, tz, { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</div>`).join('')}</div>
      <p class="muted small">Diferencia entre pleamar y bajamar hoy: unos ${fmt(td.range, 1)} m.${td.relevant ? '' : ' Marea poco significativa en esta zona.'} Calculado con un modelo de nivel del mar: no sirve para navegación. Usa las tablas oficiales de <a href="https://www.puertos.es/" target="_blank" rel="noopener">Puertos del Estado</a>.</p>`
    : '<p class="muted">Sin datos de mareas para este lugar.</p>';
  const nd = '<p class="muted">Datos temporalmente no disponibles.</p>';
  const act = (m, keys, extra = '') => (n ? verdictHtml(assess(m, n, warns, v)) + cardsHtml(keys, n, v, m) + extra + hourStrip(v, n, m, tz) : nd + extra);
  const mine = (m) => (m === mode ? 'Tu modalidad' : '');

  let s = '';
  s += section('meteo', 'Información meteorológica', 'Temperatura, viento, rachas y lluvia', n ? cardsHtml(['air', 'wind', 'gust', 'rain'], n, v, 'playa') + hourStrip(v, n, 'meteo', tz) : nd);
  s += section('playa', 'Información para ir a la playa', 'Condiciones generales, olas, viento, temperatura y lluvia', act('playa', ['waves', 'water', 'air', 'wind', 'rain', 'gust']), mine('playa'));
  s += section('pesca', 'Información para pesca', 'Recomendaciones, avisos, predicción de AEMET y normativa', (n ? verdictHtml(assess('pesca', n, warns, v)) : '') + fishingBox(v, n, fishFrom, { esc, fmt, isNum, tides, tFmt, timeAgo, whenTxt: (w) => whenTxt(w, tz) }) + (n ? hourStrip(v, n, 'pesca', tz) : ''), mine('pesca'));
  s += section('surf', 'Información para surf', 'Altura, periodo y dirección de las olas, viento', act('surf', ['waves', 'period', 'swellDir', 'wind', 'gust', 'water']), mine('surf'));
  s += section('buceo', 'Información para buceo', 'Corrientes, visibilidad, temperatura y oleaje', act('buceo', ['current', 'visibility', 'water', 'waves', 'wind', 'gust']), mine('buceo'));
  s += section('marea', 'Mareas y corrientes', 'Pleamar, bajamar y corriente superficial', `<h4>Mareas (orientativo)</h4>${tideHtml}<h4>Corriente superficial</h4>${n ? cardsHtml(['current'], n, v, 'buceo') : nd}`);
  const wsub = [activeW.length ? `${activeW.length} en vigor` : '', soonW.length ? `${soonW.length} previsto${soonW.length > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ');
  s += section('avisos', 'Avisos y fuentes oficiales', wsub ? `Avisos de AEMET: ${wsub}` : 'Avisos de AEMET y predicción oficial', warningsHtml(v), activeW.length ? '¡Aviso!' : soonW.length ? 'Previsto' : '');
  s += section('fuentes', 'Fuentes y precisión de los datos', 'Ubicación, mediciones, previsiones y distancias', provenance(v) + sources(v));
  return h + `<div class="accs">${s}</div>`;
}

// Periodo de un aviso, en palabras: «En vigor hasta el jue 18, 23:59» o «Previsto desde el jue 18, 06:00»
function whenTxt(w, tz) {
  const f = (t) => tFmt(t / 1000, tz, { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const st = warningState(w);
  if (st === 'previsto') return `Previsto desde el ${f(w.from)}${w.to ? ` hasta el ${f(w.to)}` : ''}`;
  return w.to ? `En vigor hasta el ${f(w.to)}` : 'En vigor';
}

function warningsHtml(v) {
  const f = v.freshness || {};
  let h = '';
  for (const w of v.warnings || []) {
    const st = warningState(w);
    h += `<div class="alert ${esc(w.level || 'amarillo')}${st === 'previsto' ? ' soon' : ''}"><b>${st === 'previsto' ? 'AVISO OFICIAL PREVISTO' : 'AVISO OFICIAL'} ${esc((w.level || '').toUpperCase())}${w.phenomenon ? ' · ' + esc(w.phenomenon) : ''}</b>${esc(w.zone || '')} · <b class="inl">${esc(whenTxt(w, v.tz))}</b>${w.description ? `<br>${esc(w.description)}` : ''}</div>`;
  }
  if (!(v.warnings || []).length) h += f.warnings?.fetchedAt ? `<p>No constan avisos de AEMET para esta zona en la última comprobación (${timeAgo(f.warnings.fetchedAt)}). La relación entre avisos y lugares es aproximada.</p>` : '<div class="note warn">No se han podido comprobar los avisos oficiales de AEMET. Consúltalos antes de ir.</div>';
  h += `<p class="muted small">Los avisos oficiales tienen prioridad sobre cualquier valoración de MARCHECK.</p>
    <ul class="fi-links">
      <li><a href="https://www.aemet.es/es/eltiempo/prediccion/avisos" target="_blank" rel="noopener">AEMET · Avisos meteorológicos y costeros</a></li>
      <li><a href="https://www.aemet.es/es/eltiempo/prediccion/maritima" target="_blank" rel="noopener">AEMET · Predicción marítima (costera y alta mar)</a></li>
      <li><a href="https://www.puertos.es/" target="_blank" rel="noopener">Puertos del Estado · Mareas y oleaje medido</a></li>
    </ul>`;
  return h;
}

// Procedencia: qué es medición, qué es previsión y de qué punto viene (con su distancia).
function provenance(v) {
  const g = v.grid || {};
  const row = (k, val) => `<div><dt>${k}</dt><dd>${val}</dd></div>`;
  const near = (x) => (x.km <= 2 ? `Previsión de modelo para la celda de malla que incluye esta ubicación (punto de malla a ${fmt(x.km, 1)} km). Es una previsión de zona, no exacta para la playa.`
    : `Previsión de un punto cercano, a <b>${fmt(x.km, 1)} km</b>. No es una previsión exacta para esta ubicación.`);
  const SRC = { ign: 'IGN (Nomenclátor Geográfico Básico)', aemet: 'AEMET (listado oficial de playas)', osm: 'OpenStreetMap', marcheck: 'MARCHECK', ine: 'INE' };
  const place = v.status ? `<b>${esc(TRUST[v.status][0])}.</b> ${esc((v.notes || []).join('. '))}${v.sources?.length ? `. Fuentes: ${esc(v.sources.map((x) => SRC[x] || x).join(', '))}` : ''}.`
    : v.src === 'osm-live' ? '<b>Por comprobar.</b> Resultado de la búsqueda en vivo de OpenStreetMap: todavía no está en el catálogo revisado.' : '';
  return `<dl class="prov">
    ${place ? row('Ubicación de este lugar', place) : ''}
    ${row('Mediciones en este lugar', 'No disponibles: esta versión no integra boyas ni estaciones de medida.')}
    ${row('Mar (olas, agua, corrientes)', g.marineRejectedKm ? `No se usan: el punto con datos está a ${fmt(g.marineRejectedKm, 0)} km.` : g.marine ? near(g.marine) : 'Sin datos.')}
    ${row('Tiempo (viento, temperatura, lluvia)', g.weather ? near(g.weather) : 'Sin datos.')}
  </dl>`;
}

function sources(v) {
  const f = v.freshness || {};
  const t = (x) => (x?.fetchedAt ? `${new Date(x.fetchedAt).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })} (${timeAgo(x.fetchedAt)})` : 'sin datos');
  return `<div class="src">
    <p><b>Tipo de dato:</b> previsiones de modelos numéricos. Esta versión no muestra mediciones de boyas.</p>
    <p><b>Mar:</b> ${esc(f.marine?.provider || 'sin proveedor disponible')} · actualizado ${t(f.marine)}</p>
    <p><b>Tiempo:</b> ${esc(f.weather?.provider || 'sin proveedor disponible')} · actualizado ${t(f.weather)}</p>
    ${Object.values(f.params || {}).map((x) => `<p><b>${esc(x.name)}:</b> ${esc(x.provider)} (donde la fuente principal no lo da) · actualizado ${t(x)}</p>`).join('')}
    ${f.schedule ? `<p><b>Actualización:</b> dos veces al día, a las ${f.schedule.hours.map((h) => String(h).padStart(2, '0') + ':00').join(' y ')} (hora peninsular). Próxima: ${esc(f.schedule.nextLabel)}. Entre medias se muestra la última previsión guardada con su antigüedad.</p>` : ''}
    <p class="muted small">Todas las consultas las hace el servidor de MARCHECK y se comparten entre usuarios. Si un proveedor falla, se usa otro compatible; si ninguno responde, se indica la antigüedad de la última previsión.</p>
    <p><b>Avisos:</b> AEMET Meteoalerta · comprobado ${t(f.warnings)}. Los avisos se asocian por provincia o litoral; consulta siempre <a href="https://www.aemet.es/es/eltiempo/prediccion/avisos" rel="noopener">aemet.es</a>.</p>
    <p>Catálogo de playas: IGN (Nomenclátor Geográfico Básico, CC BY 4.0), listado oficial de playas de AEMET y © colaboradores de <a href="https://www.openstreetmap.org/copyright" rel="noopener">OpenStreetMap</a> (ODbL); búsqueda en vivo con Photon (komoot).</p>
    <p>${attribution(f)}. MARCHECK no garantiza la seguridad de ninguna actividad.</p>
  </div>`;
}

// Atribución obligatoria de cada proveedor que ha dado datos a esta ficha
function attribution(f) {
  const ids = new Set([f.marine?.providerId, f.weather?.providerId, ...(Object.keys(f.params || {}).length ? ['aemet'] : [])].filter(Boolean));
  const out = [];
  if ([...ids].some((x) => x.startsWith('copernicus'))) out.push('Generado con información del <a href="https://marine.copernicus.eu/" rel="noopener">Servicio Marino Copernicus de la UE</a>');
  if (ids.has('noaa')) out.push('Oleaje: NOAA WaveWatch III, distribuido por <a href="https://www.pacioos.hawaii.edu/" rel="noopener">PacIOOS</a>');
  if (ids.has('stormglass')) out.push('<a href="https://stormglass.io/" rel="noopener">Stormglass</a>');
  if (ids.has('metno')) out.push('Datos de <a href="https://api.met.no/" rel="noopener">MET Norway</a> (CC BY 4.0)');
  if (ids.has('aemet')) out.push('Información elaborada por la <a href="https://www.aemet.es/" rel="noopener">Agencia Estatal de Meteorología</a>');
  if (ids.has('demo')) out.push('DATOS FICTICIOS de demostración');
  return out.length ? out.join(' · ') : 'Sin proveedor de datos disponible ahora';
}

// ---------------- Aplicación instalable (PWA) ----------------
const servedApp = !BASE && /^https?:$/.test(location.protocol);
if (servedApp && 'serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
const standaloneApp = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
if (standaloneApp) document.body.classList.add('is-app');
let installEvt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; $('#install-btn').hidden = false; });
$('#install-btn').addEventListener('click', async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice.catch(() => null); installEvt = null; $('#install-btn').hidden = true; });
window.addEventListener('appinstalled', () => { $('#install-btn').hidden = true; });
// iPhone/iPad (Safari no muestra aviso de instalación): consejo una sola vez
if (servedApp && !standaloneApp && /iphone|ipad|ipod/i.test(navigator.userAgent) && !store('mc-ios-tip')) {
  setTimeout(() => { $('#ios-tip').hidden = false; }, 4000);
}
$('#ios-tip-close').addEventListener('click', () => { $('#ios-tip').hidden = true; store('mc-ios-tip', '1'); });
// Sin conexión
const netState = () => { $('#offline').hidden = navigator.onLine; document.body.classList.toggle('is-offline', !navigator.onLine); };
window.addEventListener('online', () => { netState(); loadPlaces(); if (openId) openPlace(openId, true); });
window.addEventListener('offline', netState);
netState();

// ---------------- Arranque y refresco automático ----------------
setMode(mode);
loadPlaces();
initFilters();
$('#nf-open').addEventListener('click', () => renderNotFound($('#q').value.trim()));
setInterval(() => { loadPlaces(); if (openId) openPlace(openId, true); }, 10 * 60000);

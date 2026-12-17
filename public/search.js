// MARCHECK — motor de búsqueda de playas (módulo puro: navegador, servidor y pruebas).
// Entrada de catálogo: { id, name, alt:[], muni, prov, ccaa, island, lat, lon, type, src }

export function norm(s) {
  return String(s || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[''`´]/g, ' ').replace(/[^a-z0-9ñç]+/g, ' ').trim();
}

// Palabras genéricas que no deben decidir una búsqueda («playa de la Turbia» = «Turbia»).
const GENERIC = new Set(['playa', 'playas', 'praia', 'praias', 'platja', 'platges', 'hondartza', 'hondartzak', 'cala', 'calas', 'calo', 'caleta',
  'de', 'del', 'la', 'las', 'los', 'el', 'd', 'l', 'da', 'das', 'do', 'dos', 'des', 'sa', 'ses', 'es', 'en', 'y', 'i', 'e', 'a', 'o', 'puerto', 'port', 'porto']);

const tokens = (s) => norm(s).split(' ').filter(Boolean);
const keyTokens = (s) => { const t = tokens(s); const k = t.filter((x) => !GENERIC.has(x)); return k.length ? k : t; };

function lev1(a, b) { // ¿distancia de edición ≤ 1?
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, d = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++d > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return d + (a.length - i) + (b.length - j) <= 1;
}

const fuzzyPrefix = (t, x) => [0, 1, -1].some((k) => lev1(t, x.slice(0, t.length + k)));

// Prepara el índice una vez (cadenas normalizadas).
export function buildIndex(list) {
  return list.map((e) => {
    const names = [e.name, ...(e.alt || [])].filter(Boolean);
    const nn = names.map(norm);
    return { e, names: nn, nameKeys: nn.map((n) => keyTokens(n).join(' ')), nameToks: names.map(tokens), muni: norm(e.muni), all: tokens(names.join(' ')),
      place: tokens(`${e.muni || ''} ${e.prov || ''} ${e.island || ''} ${e.ccaa || ''}`) };
  });
}

export function matchesFilters(e, f = {}) {
  if (f.ccaa && !eqArea(e.ccaa, f.ccaa)) return false;
  if (f.prov && !eqArea(e.prov, f.prov)) return false;
  if (f.island && !eqArea(e.island, f.island)) return false;
  return true;
}

function score(ix, q, qk, fuzzy) {
  const qn = q.join(' '), qkj = qk.join(' ');
  let best = 0;
  ix.names.forEach((n, i) => {
    const nk = ix.nameKeys[i];
    if (n === qn || nk === qkj) best = Math.max(best, 100 - i);
    else if (n.startsWith(qn) || nk.startsWith(qkj)) best = Math.max(best, 85 - i);
    else {
      const toks = ix.nameToks[i];
      const ok = qk.every((t) => toks.some((x) => x.startsWith(t) || (fuzzy && t.length >= 5 && fuzzyPrefix(t, x))));
      if (ok) best = Math.max(best, (fuzzy ? 45 : 65) - i + (n.includes(qkj) ? 8 : 0));
    }
  });
  if (!best) {
    // Palabras en el nombre y el resto en el municipio, provincia, isla o comunidad («turbia fuerteventura», «calas menorca»)
    const inPlace = (t) => ix.place.some((x) => x.startsWith(t));
    const inName = qk.filter((t) => ix.all.some((x) => x.startsWith(t)));
    const rest = qk.filter((t) => !inName.includes(t));
    const generic = q.some((t) => GENERIC.has(t)) && !inName.length; // «playa pájara», «cala santanyí»
    if (inName.length && rest.length && rest.every(inPlace)) best = 40;
    else if (qk.length && !inName.length && qk.every(inPlace)) best = ix.muni.split(' ').some((x) => qk.some((t) => x.startsWith(t))) ? 22 : (generic ? 18 : 15);
  }
  return best;
}

export function search(index, query, filters = {}, limit = 20) {
  const q = tokens(query);
  if (!q.length || norm(query).length < 2) return [];
  const qk = keyTokens(query);
  const run = (fuzzy) => {
    const out = [];
    for (const ix of index) {
      if (!matchesFilters(ix.e, filters)) continue;
      const s = score(ix, q, qk, fuzzy);
      if (s) out.push({ s, e: ix.e });
    }
    return out;
  };
  let res = run(false), approx = false;
  if (!res.length) { res = run(true); approx = res.length > 0; } // tolerancia a una errata
  const rank = { verificada: 0, abierta: 1, revisar: 2 };
  res.sort((a, b) => b.s - a.s || (rank[a.e.status] ?? 1) - (rank[b.e.status] ?? 1) || (a.e.featured ? -1 : 0) - (b.e.featured ? -1 : 0) || a.e.name.localeCompare(b.e.name, 'es'));
  return res.slice(0, limit).map((r) => ({ ...r.e, score: r.s, approx }));
}

export function distKm(a, b, c, d) {
  const r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(x));
}

export function nearby(list, lat, lon, km = 20, limit = 10) {
  return list.map((e) => ({ e, d: distKm(lat, lon, e.lat, e.lon) })).filter((x) => x.d <= km)
    .sort((a, b) => a.d - b.d).slice(0, limit).map((x) => ({ ...x.e, distKm: +x.d.toFixed(1) }));
}

// Listas para los filtros: comunidades → provincias → islas.
export function filterOptions(list) {
  const ccaa = {}, islands = {};
  for (const e of list) {
    if (!e.ccaa) continue;
    (ccaa[e.ccaa] ||= new Set()).add(e.prov || '');
    if (e.island) (islands[e.prov || ''] ||= new Set()).add(e.island);
  }
  const s = (set) => [...set].filter(Boolean).sort((a, b) => a.localeCompare(b, 'es'));
  return {
    ccaa: Object.keys(ccaa).sort((a, b) => a.localeCompare(b, 'es')),
    prov: Object.fromEntries(Object.entries(ccaa).map(([k, v]) => [k, s(v)])),
    islands: Object.fromEntries(Object.entries(islands).map(([k, v]) => [k, s(v)])),
  };
}

// Coordenadas escritas por el usuario: «43.46, -3.80», «43,46 -3,80», «43°27'36"N 3°48'W».
export function parseCoords(text) {
  const t = String(text || '').trim().toUpperCase().replace(/[º˚]/g, '°').replace(/[’′]/g, "'").replace(/[”″]/g, '"');
  const dms = [...t.matchAll(/(\d+(?:[.,]\d+)?)\s*°\s*(?:(\d+(?:[.,]\d+)?)\s*'\s*)?(?:(\d+(?:[.,]\d+)?)\s*"\s*)?([NSEOW])/g)];
  if (dms.length === 2) {
    const v = dms.map((m) => {
      const n = (x) => (x ? parseFloat(x.replace(',', '.')) : 0);
      let d = n(m[1]) + n(m[2]) / 60 + n(m[3]) / 3600;
      if (m[4] === 'S' || m[4] === 'W' || m[4] === 'O') d = -d;
      return { d, axis: 'NS'.includes(m[4]) ? 'lat' : 'lon' };
    });
    const lat = v.find((x) => x.axis === 'lat'), lon = v.find((x) => x.axis === 'lon');
    if (lat && lon) return { lat: lat.d, lon: lon.d };
    return null;
  }
  let nums;
  if (/;/.test(t)) nums = t.split(';').map((x) => x.trim().replace(',', '.'));
  else if (/^-?\d+,\d+\s+-?\d+,\d+$/.test(t)) nums = t.split(/\s+/).map((x) => x.replace(',', '.'));
  else nums = t.split(/[\s,]+/).filter(Boolean);
  if (nums.length !== 2) return null;
  const [lat, lon] = nums.map(Number);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}

export const SPAIN = { minLat: 27.4, maxLat: 44.2, minLon: -18.6, maxLon: 4.6 };
export const inSpain = (lat, lon) => lat >= SPAIN.minLat && lat <= SPAIN.maxLat && lon >= SPAIN.minLon && lon <= SPAIN.maxLon;

// Equivalencias para comparar comunidades y provincias escritas en distintas lenguas (resultados en vivo de OSM).
const SYN = [
  ['cataluna', 'catalunya'], ['comunitat valenciana', 'comunidad valenciana', 'pais valencia'], ['illes balears', 'islas baleares'],
  ['pais vasco', 'euskadi', 'pais vasco euskadi'], ['principado de asturias', 'asturias'], ['region de murcia', 'murcia'],
  ['a coruna', 'la coruna'], ['bizkaia', 'vizcaya'], ['gipuzkoa', 'guipuzcoa'], ['girona', 'gerona'], ['castellon', 'castello', 'castellon castello'],
  ['valencia', 'valencia valencia'], ['eivissa', 'ibiza'], ['alicante', 'alacant', 'alicante alacant'], ['las palmas', 'provincia de las palmas'], ['santa cruz de tenerife', 'provincia de santa cruz de tenerife'],
];
export function sameArea(a, b) {
  const x = norm(a).replace(/^(provincia de |comunidad de |comunitat de )/, ''), y = norm(b).replace(/^(provincia de |comunidad de |comunitat de )/, '');
  if (!x || !y) return false;
  if (x === y || x.includes(y) || y.includes(x)) return true;
  return SYN.some((g) => g.includes(x) && g.includes(y));
}

// Igualdad estricta (o equivalencia de idioma) para los filtros del catálogo.
export function eqArea(a, b) {
  const x = norm(a), y = norm(b);
  if (!x || !y) return false;
  return x === y || SYN.some((g) => g.includes(x) && g.includes(y));
}

// Nombre sin palabras genéricas ni idioma («Praia de Riazor» = «Playa de Riazor» = «riazor»): para unir duplicados.
export const coreName = (s) => keyTokens(s).join(' ');
export function sameBeach(a, b, maxKm = 2.5) {
  if (distKm(a.lat, a.lon, b.lat, b.lon) > maxKm) return false;
  const x = coreName(a.name), y = coreName(b.name);
  return !!x && !!y && (x === y || norm(a.name).includes(norm(b.name)) || norm(b.name).includes(norm(a.name)));
}

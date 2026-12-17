#!/usr/bin/env node
// MARCHECK — construye data/beaches.json con todas las playas, calas, zonas de baño y puertos con nombre
// registrados en OpenStreetMap en las provincias costeras de España.
//
// Para cada lugar guarda: nombre, nombres alternativos, municipio, provincia, comunidad autónoma, isla y coordenadas.
// - Nombre y coordenadas: tal como están en OpenStreetMap (centro del elemento). No se inventa nada.
// - Municipio e isla: los límites administrativos de OSM que contienen el lugar (consulta is_in de Overpass).
// - Provincia y comunidad: la provincia consultada.
//
// Uso:  node scripts/build-catalog.mjs              (todas las provincias)
//       node scripts/build-catalog.mjs C PO         (solo algunas, por código ISO)
// Variables: OVERPASS_URL (por defecto el servidor público de overpass-api.de), CONTACT_EMAIL.
// Tarda entre 20 y 60 minutos: se hace una consulta por provincia, con pausas, para respetar el servicio público.
// Licencia de los datos: © colaboradores de OpenStreetMap, ODbL. Hay que citarlo en la aplicación (ya se hace).

import fs from 'node:fs';
import path from 'node:path';

const OVERPASS = process.env.OVERPASS_URL || 'https://overpass-api.de/api/interpreter';
const OUT = new URL('../data/sources/osm_raw.json', import.meta.url).pathname;
const FEATURED = new URL('../data/catalog.json', import.meta.url).pathname;
const UA = `MARCHECK catalog builder (+${process.env.CONTACT_EMAIL || 'sin-contacto'})`;

// Provincias costeras: código(s) ISO 3166-2 usados en OSM, nombre y comunidad autónoma.
export const PROVINCES = [
  ['C', 'A Coruña', 'Galicia'], ['LU', 'Lugo', 'Galicia'], ['PO', 'Pontevedra', 'Galicia'],
  ['O|AS', 'Asturias', 'Principado de Asturias'], ['S|CB', 'Cantabria', 'Cantabria'],
  ['BI', 'Bizkaia', 'País Vasco'], ['SS', 'Gipuzkoa', 'País Vasco'],
  ['GI', 'Girona', 'Cataluña'], ['B', 'Barcelona', 'Cataluña'], ['T', 'Tarragona', 'Cataluña'],
  ['CS', 'Castellón', 'Comunitat Valenciana'], ['V', 'Valencia', 'Comunitat Valenciana'], ['A', 'Alicante', 'Comunitat Valenciana'],
  ['MU|MC', 'Murcia', 'Región de Murcia'],
  ['AL', 'Almería', 'Andalucía'], ['GR', 'Granada', 'Andalucía'], ['MA', 'Málaga', 'Andalucía'], ['CA', 'Cádiz', 'Andalucía'], ['H', 'Huelva', 'Andalucía'],
  ['PM|IB', 'Illes Balears', 'Illes Balears'], ['GC', 'Las Palmas', 'Canarias'], ['TF', 'Santa Cruz de Tenerife', 'Canarias'],
  ['CE', 'Ceuta', 'Ceuta'], ['ML', 'Melilla', 'Melilla'],
];

export function query(codes) {
  return `[out:json][timeout:900];
area["ISO3166-2"~"^ES-(${codes})$"]->.p;
(
  nwr["natural"="beach"]["name"](area.p);
  nwr["natural"="bay"]["name"~"^(cala|caló|calo|caleta|racó|raco|ensenada|enseada|playa|praia|platja)",i](area.p);
  nwr["leisure"="bathing_place"]["name"](area.p);
  nwr["leisure"="marina"]["name"](area.p);
  nwr["harbour"="yes"]["name"](area.p);
  nwr["landuse"="harbour"]["name"](area.p);
)->.all;
foreach.all->.e(
  .e out center tags;
  (node.e; node(w.e);)->.n1;
  way(r.e)->.rw; node(w.rw)->.n2;
  (.n1; .n2;)->.n;
  .n is_in->.a;
  area.a["boundary"="administrative"]["admin_level"="8"]->.m; .m out tags;
  area.a["place"~"^(island|islet)$"]->.i; .i out tags;
);`;
}

const ALT_KEYS = ['alt_name', 'name:es', 'name:ca', 'name:gl', 'name:eu', 'name:ast', 'loc_name', 'old_name', 'official_name', 'short_name', 'alt_name:es', 'alt_name:ca', 'alt_name:gl'];

function typeOf(t) {
  if (t.leisure === 'marina' || t.harbour === 'yes' || t.landuse === 'harbour') return 'puerto';
  if (t.leisure === 'bathing_place') return 'zona-bano';
  if (t.natural === 'bay' || /^(cala|caló|calo|caleta|racó)\b/i.test(t.name || '')) return 'cala';
  return 'playa';
}

// Convierte la salida secuencial de Overpass (elemento, sus municipios, sus islas…) en registros.
export function parse(json, prov, ccaa) {
  const out = [];
  let cur = null;
  for (const el of json.elements || []) {
    if (el.type === 'area') {
      if (!cur) continue;
      const t = el.tags || {};
      if (t.boundary === 'administrative' && t.admin_level === '8' && !cur.muni) cur.muni = t.name || '';
      if (/^(island|islet)$/.test(t.place || '') && !cur.island) cur.island = t.name || '';
      continue;
    }
    const t = el.tags || {};
    const lat = el.lat ?? el.center?.lat, lon = el.lon ?? el.center?.lon;
    if (!t.name || typeof lat !== 'number' || typeof lon !== 'number') { cur = null; continue; }
    const alt = new Set();
    for (const k of ALT_KEYS) for (const v of String(t[k] || '').split(';')) { const s = v.trim(); if (s && s !== t.name) alt.add(s); }
    cur = {
      id: `osm-${el.type[0]}${el.id}`, name: t.name, alt: [...alt], muni: '', prov, ccaa, island: '',
      lat: +lat.toFixed(5), lon: +lon.toFixed(5), type: typeOf(t), src: 'osm',
    };
    out.push(cur);
  }
  // Sin municipio en OSM: se deja vacío (o addr:city si existe), nunca inventado.
  return out;
}

// Une elementos repetidos (una misma playa dibujada en varios trozos con el mismo nombre a menos de 400 m).
export function dedupe(list) {
  const key = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const out = [];
  const seen = new Set();
  for (const e of list) {
    if (seen.has(e.id)) continue;
    seen.add(e.id);
    const dup = out.find((o) => key(o.name) === key(e.name) && Math.abs(o.lat - e.lat) < 0.004 && Math.abs(o.lon - e.lon) < 0.005);
    if (dup) { for (const a of e.alt) if (!dup.alt.includes(a)) dup.alt.push(a); if (!dup.muni) dup.muni = e.muni; if (!dup.island) dup.island = e.island; continue; }
    out.push(e);
  }
  return out;
}

async function runQuery(q) {
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(OVERPASS, { method: 'POST', headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q), signal: AbortSignal.timeout(1000 * 1000) });
      if (r.status === 429 || r.status === 504) throw new Error(`Overpass ocupado (HTTP ${r.status})`);
      if (!r.ok) throw new Error(`Overpass HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
      return await r.json();
    } catch (e) {
      console.warn(`  intento ${i + 1} fallido: ${e.message}`);
      await new Promise((res) => setTimeout(res, 30000 * (i + 1)));
    }
  }
  throw new Error('Overpass no respondió tras 4 intentos');
}

async function main() {
  const only = process.argv.slice(2).map((s) => s.toUpperCase());
  const todo = PROVINCES.filter(([c]) => !only.length || c.split('|').some((x) => only.includes(x)));
  const previous = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : { places: [] };
  let all = only.length ? previous.places.filter((p) => !todo.some(([, name]) => name === p.prov)) : [];
  const report = [];
  for (const [codes, prov, ccaa] of todo) {
    process.stdout.write(`${prov}… `);
    try {
      const json = await runQuery(query(codes));
      const items = parse(json, prov, ccaa);
      if (!items.length) throw new Error('0 resultados (¿código de provincia no encontrado en OSM?)');
      all.push(...items);
      const noMuni = items.filter((x) => !x.muni).length;
      report.push({ prov, n: items.length, noMuni });
      console.log(`${items.length} lugares (${noMuni} sin municipio en OSM)`);
    } catch (e) {
      report.push({ prov, error: e.message });
      console.log(`ERROR: ${e.message}`);
      // Conservamos lo que hubiera de una ejecución anterior para esa provincia
      all.push(...previous.places.filter((p) => p.prov === prov));
    }
    await new Promise((r) => setTimeout(r, 8000));
  }
  all = dedupe(all);
  const failed = report.filter((r) => r.error);
  fs.writeFileSync(OUT, JSON.stringify({
    _fuente: 'OpenStreetMap (© colaboradores de OpenStreetMap, ODbL). Generado con scripts/build-catalog.mjs',
    generated: new Date().toISOString(), report, places: all,
  }));
  console.log(`\nTotal: ${all.length} lugares → ${path.relative(process.cwd(), OUT)}`);
  if (failed.length) { console.log(`Provincias con error: ${failed.map((f) => f.prov).join(', ')}. Vuelve a lanzarlas: node scripts/build-catalog.mjs <códigos>`); process.exitCode = 1; }
}

if (import.meta.url === `file://${process.argv[1]}`) main();

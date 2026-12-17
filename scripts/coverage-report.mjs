// Informe de cobertura del catálogo de MARCHECK (resultados reales, calculados sobre los datos del proyecto).
// Uso: node scripts/coverage-report.mjs > COBERTURA.txt
import fs from 'node:fs';
import { buildIndex, search, sameBeach, norm } from '../public/search.js';

const featured = JSON.parse(fs.readFileSync(new URL('../data/catalog.json', import.meta.url))).places.map((f) => ({ ...f, featured: true, alt: [...(f.alt || [])] }));
const beaches = JSON.parse(fs.readFileSync(new URL('../data/beaches.json', import.meta.url))).places;
const all = [...featured];
for (const e of beaches) { const t = all.find((f) => f.featured && sameBeach(f, e)); if (t) { if (e.name !== t.name && !t.alt.includes(e.name)) t.alt.push(e.name); } else all.push(e); }

const ST = ['verificada', 'abierta', 'revisar'];
const LBL = { verificada: 'Verificadas', abierta: 'Fuente abierta (OSM)', revisar: 'Por comprobar' };
const out = [];
const p = (s = '') => out.push(s);
const pad = (s, n) => String(s).padEnd(n);
const cnt = (list) => Object.fromEntries(ST.map((s) => [s, list.filter((e) => (e.status || 'abierta') === s).length]));

p('INFORME DE COBERTURA — MARCHECK');
p(`Generado: ${new Date().toISOString().slice(0, 10)}`);
p('');
p('QUÉ SIGNIFICA CADA ESTADO');
p('  Verificadas ......... están en el listado oficial de playas de AEMET y su coordenada cae dentro del municipio oficial');
p('                        que declara (límites del IGN), o son lugares destacados que coinciden con uno de ellos.');
p('  Fuente abierta ...... OpenStreetMap (playas con nombre), con el municipio asignado por los límites del IGN.');
p('  Por comprobar ....... dato oficial incoherente, municipio asignado a más de 1 km, nombre que no parece oficial');
p('                        o coordenadas aproximadas sin respaldo en ninguna fuente.');
p('');
const c = cnt(all);
p(`TOTAL: ${all.length} lugares  ·  ${c.verificada} verificadas  ·  ${c.abierta} de fuente abierta  ·  ${c.revisar} por comprobar`);
p('');
p(pad('Comunidad autónoma', 26) + pad('Total', 8) + pad('Verif.', 8) + pad('OSM', 8) + 'Revisar');
const by = {};
for (const e of all) (by[e.ccaa || '—'] ||= []).push(e);
for (const [k, list] of Object.entries(by).sort((a, b) => b[1].length - a[1].length)) {
  const x = cnt(list); p(pad(k, 26) + pad(list.length, 8) + pad(x.verificada, 8) + pad(x.abierta, 8) + x.revisar);
}
p('');
p(pad('Provincia', 26) + pad('Total', 8) + pad('Verif.', 8) + pad('OSM', 8) + 'Revisar');
const bp = {};
for (const e of all) (bp[e.prov || '—'] ||= []).push(e);
for (const [k, list] of Object.entries(bp).sort((a, b) => b[1].length - a[1].length)) {
  const x = cnt(list); p(pad(k, 26) + pad(list.length, 8) + pad(x.verificada, 8) + pad(x.abierta, 8) + x.revisar);
}
p('');
p('Por isla:');
const bi = {};
for (const e of all) if (e.island) (bi[e.island] ||= []).push(e);
for (const [k, list] of Object.entries(bi).sort((a, b) => b[1].length - a[1].length)) { const x = cnt(list); p(`  ${pad(k, 16)} ${pad(list.length, 5)} (verificadas ${x.verificada}, OSM ${x.abierta}, por comprobar ${x.revisar})`); }

p('');
p('FUERTEVENTURA — LISTA COMPLETA');
for (const e of all.filter((e) => e.island === 'Fuerteventura').sort((a, b) => (a.muni || '').localeCompare(b.muni || '', 'es') || a.name.localeCompare(b.name, 'es'))) {
  p(`  [${pad(LBL[e.status || 'abierta'], 20)}] ${e.name} — ${e.muni}${e.alt?.length ? `  (también: ${e.alt.join(', ')})` : ''}`);
}

p('');
p('DATOS OFICIALES CON INCOHERENCIAS (marcados «por comprobar»)');
for (const e of all.filter((e) => e.status === 'revisar' && (e.src || []).includes('aemet'))) p(`  ${e.name} (${e.muni}): ${(e.notes || []).join('; ')}`);
p('');
p('DESTACADOS SIN RESPALDO EN NINGUNA FUENTE (coordenadas aproximadas)');
for (const e of all.filter((e) => e.featured && e.status === 'revisar' && !(e.src || []).includes('aemet') && !(e.src || []).includes('osm'))) p(`  ${e.name} (${e.muni || e.place})`);

const ix = buildIndex(all);
const test = (title, qs) => {
  p(''); p(title);
  for (const q of qs) {
    const r = search(ix, q, {}, 3);
    const ok = r.length && !r[0].approx;
    p(`  ${ok ? 'ENCONTRADA ' : r.length ? 'APROXIMADA ' : 'NO ESTÁ    '} «${q}»${r.length ? ' → ' + r.map((e) => `${e.name} (${e.muni || '?'}${e.island ? ', ' + e.island : ''}) [${LBL[e.status || 'abierta']}]`).join(' | ') : ''}`);
  }
};
test('BÚSQUEDAS DE LA REVISIÓN (lista del usuario)', ['La Turbia', 'Cofete', 'Ajuy', 'Esquinzo', 'Butihondo', 'Matas Blancas', 'Morro Jable', 'Playa del Silencio', 'Benijo', 'Las Catedrales']);
test('BÚSQUEDAS POR NOMBRE ALTERNATIVO', ['Aguas Santas', 'Praia das Catedrais', 'Zarauz', 'Fuenterrabía', 'La Kontxa', 'Plencia', 'Sotavento de Jandía', 'El Matorral', 'Riazor', 'Orzán']);
test('BÚSQUEDAS POR MUNICIPIO', ['playa pájara', 'playa tuineje', 'playa la oliva', 'cala santanyí', 'playa llanes', 'playa sanxenxo']);
test('PLAYAS PEQUEÑAS Y POCO CONOCIDAS', ['Gulpiyuri', 'Torimbia', 'Langre', 'Covachos', 'Cala Varques', 'Cala Estreta', "Cala d'Hort", 'Caló des Moro', 'Güi-Güi', 'Charco Verde', 'Lourido', 'Majanicho', 'Cantarriján', 'Calnegre', 'Arnielles', 'Pormenande', 'Xilloi', 'Mexilloeira', 'Saturraran', 'Cala Montjoi', 'Mónsul', 'Ses Illetes']);
p('');
p('LIMITACIONES CONOCIDAS (no afirmamos que estén todas las playas)');
p('  · La fuente abierta es una instantánea de OpenStreetMap (natural=beach con nombre). Faltan calas etiquetadas de otra forma,');
p('    zonas de baño, puertos y la mayoría de nombres alternativos. Se completaría ejecutando scripts/build-catalog.mjs con acceso a Overpass.');
p('  · El listado de AEMET (591 playas) cubre las playas con predicción oficial; no es un inventario completo.');
p('  · El catálogo del Ministerio (Guía de Playas, ~3.500 playas con variantes de nombre) no se ha podido descargar desde el entorno de desarrollo.');
p('  · Cataluña, País Vasco y algunas islas siguen con cobertura baja frente al número real de playas.');
console.log(out.join('\n'));

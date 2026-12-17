// Pruebas de búsqueda sobre el catálogo real: imprime el primer resultado de cada consulta.
import fs from 'node:fs';
import { buildIndex, search, sameBeach } from '../public/search.js';
const R = new URL('../data/', import.meta.url);
const featured = JSON.parse(fs.readFileSync(new URL('catalog.json', R))).places.map((f) => ({ ...f, featured: true, alt: [...(f.alt || [])] }));
const all = [...featured];
for (const e of JSON.parse(fs.readFileSync(new URL('beaches.json', R))).places) { const t = all.find((f) => f.featured && sameBeach(f, e)); if (t) t.alt.push(e.name); else all.push(e); }
const locs = JSON.parse(fs.readFileSync(new URL('localities.json', R))).places;
const ix = buildIndex(all), lix = buildIndex(locs);
const Q = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
let ok = 0, n = 0; const lines = [];
for (const [ccaa, qs] of Object.entries(Q)) {
  lines.push(`\n${ccaa}`);
  for (const [q, expectMuni] of qs) {
    n++;
    const r = search(ix, q, {}, 3)[0];
    const l = search(lix, q, {}, 1).filter((e) => !e.approx && e.score >= 40)[0];
    let s;
    if (r && !r.approx) s = `${r.name} — ${[r.muni, r.island, r.prov].filter(Boolean).join(' · ')} — ${({ verificada: 'Verificada', abierta: 'Una sola fuente', revisar: 'Por comprobar' })[r.status]}`;
    else if (l) s = `(sin playa con ese nombre) → localidad ${l.name}, ${l.muni}: se muestran las playas cercanas`;
    else s = r ? `NO ENCONTRADA (solo parecidas: ${r.name}, ${r.muni})` : 'NO ENCONTRADA';
    const good = !s.startsWith('NO') && (!expectMuni || (r && !r.approx && r.muni === expectMuni) || (l && l.muni === expectMuni));
    if (good) ok++;
    lines.push(`  ${good ? '✔' : '✘'} «${q}» → ${s}${!good && expectMuni ? `  [esperado: ${expectMuni}]` : ''}`);
  }
}
console.log(lines.join('\n')); console.log(`\nResultado: ${ok} de ${n} búsquedas correctas.`);

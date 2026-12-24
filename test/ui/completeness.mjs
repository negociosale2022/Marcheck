// Completitud: para cada lugar, ¿están todos los parámetros de las cuatro modalidades en la hora actual y en las
// próximas horas? Uso: node test/ui/completeness.mjs http://localhost:8787 [muestra=300]
import fs from 'node:fs';
const S = (process.argv[2] || 'http://localhost:8787').replace(/\/$/, ''), N = Number(process.argv[3] || 300);
const PARAMS = { // por modalidad
  PLAYA: ['sst', 'wind', 'windDir', 'waveHeight', 'airTemp', 'precipProb'],
  SURF: ['waveHeight', 'waveDir', 'wavePeriod', 'swellHeight', 'swellDir', 'swellPeriod', 'wind', 'gust', 'windDir'],
  PESCA: ['wind', 'gust', 'windDir', 'waveHeight', 'seaLevel', 'curVel'],
  BUCEO: ['curVel', 'curDir', 'waveHeight', 'sst'],
};
const ALL = [...new Set(Object.values(PARAMS).flat())];
const feat = JSON.parse(fs.readFileSync(new URL('../../data/catalog.json', import.meta.url))).places.map((p) => p.id);
const beaches = JSON.parse(fs.readFileSync(new URL('../../data/beaches.json', import.meta.url))).places.map((p) => p.id);
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const sample = [...feat, ...beaches.sort(() => rnd() - 0.5).slice(0, N)];
const miss = Object.fromEntries(ALL.map((k) => [k, 0])), noMarine = [], errors = [];
let ok = 0, hoursOk = 0, tidesOk = 0;
for (const id of sample) {
  const r = await fetch(`${S}/api/beach/${encodeURIComponent(id)}`, { headers: { 'X-Forwarded-For': `10.77.${ok % 250}.${errors.length % 250}` } });
  const b = await r.json();
  if (!r.ok || !b.now) { errors.push(`${id}: ${r.status} ${b.reason || ''}`); continue; }
  ok++;
  if (b.noMarine) noMarine.push(b.name);
  for (const k of ALL) if (b.now[k] == null && !(b.noMarine && !['wind', 'gust', 'windDir', 'airTemp', 'precipProb'].includes(k))) miss[k]++;
  const fut = b.hours.filter((h) => h.t * 1000 > Date.now());
  if (fut.length >= 40) hoursOk++;
  if (b.hours.filter((h) => h.seaLevel != null).length >= 24) tidesOk++;
}
console.log(JSON.stringify({ consultados: sample.length, conDatos: ok, errores: errors.slice(0, 5), sinMarEnElPunto: noMarine.length,
  conPrevisionDe40hOMas: hoursOk, conMareasDelDia: tidesOk, parametrosQueFaltanEnLaHoraActual: miss }, null, 1));

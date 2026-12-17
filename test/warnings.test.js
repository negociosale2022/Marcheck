// Avisos de AEMET con el formato real del RSS: fenómeno, periodo de validez y estado (en vigor / previsto / caducado).
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRss, warningsFor } from '../server/sources/aemet.js';
import { warningState, assess } from '../public/assess.js';

const d = (ms) => { const x = new Date(ms + 3600e3); return `${String(x.getUTCHours()).padStart(2, '0')}:${String(x.getUTCMinutes()).padStart(2, '0')} ${String(x.getUTCDate()).padStart(2, '0')}-${String(x.getUTCMonth() + 1).padStart(2, '0')}-${x.getUTCFullYear()}`; };
const now = Date.now();
const rss = (items) => `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>AEMET</title>${items.map(([t, a, b]) => `<item><title>${t}</title><description>Aviso de costeros de nivel naranja de ${d(a)} CET (UTC+1) a ${d(b)} CET (UTC+1).</description></item>`).join('')}</channel></rss>`;

test('lee el formato real «Aviso. Nivel naranja. Costeros. Zona»', () => {
  const [w] = parseRss(rss([['Aviso. Nivel naranja. Costeros. Noroeste de A Coruña', now - 3600e3, now + 3600e3]]));
  assert.equal(w.level, 'naranja'); assert.equal(w.phenomenon, 'costeros'); assert.equal(w.zone, 'Noroeste de A Coruña');
  assert.ok(Math.abs(w.from - (now - 3600e3)) < 60e3, 'hora de inicio (UTC+1)');
  assert.equal(warningState(w, now), 'activo');
});
test('un aviso para pasado mañana es «previsto» y no cambia la valoración de hoy', () => {
  const list = parseRss(rss([['Aviso. Nivel naranja. Costeros. Oeste de A Coruña', now + 48 * 3600e3, now + 60 * 3600e3]]));
  assert.equal(warningState(list[0], now), 'previsto');
  const calm = { waveHeight: 0.3, wavePeriod: 8, wind: 8, gust: 12, sst: 20, airTemp: 24, precipProb: 0 };
  assert.notEqual(assess('playa', calm, list, {}).title, 'Aviso naranja en la zona');
  const active = parseRss(rss([['Aviso. Nivel naranja. Costeros. Oeste de A Coruña', now - 3600e3, now + 3600e3]]));
  assert.equal(assess('playa', calm, active, {}).title, 'Aviso naranja en la zona');
});
test('los avisos caducados no se muestran', () => {
  const list = parseRss(rss([['Aviso. Nivel naranja. Costeros. Oeste de A Coruña', now - 9 * 3600e3, now - 3600e3]]));
  assert.equal(warningsFor(list, ['coruña']).length, 0);
});

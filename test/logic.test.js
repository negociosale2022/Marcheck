import test from 'node:test';
import assert from 'node:assert/strict';
import { windLabel, seaLabel, waterLabel, assess, windRelative, tides } from '../public/assess.js';
import { parseRss, warningsFor, decodeXml } from '../server/sources/aemet.js';

test('ejemplos del documento de requisitos', () => {
  assert.equal(windLabel(44).text, 'FUERTE VIENTO');
  assert.equal(seaLabel(0.2).text, 'MAR TRANQUILO');
  assert.equal(waterLabel(19).text, 'AGUA FRESCA');
});

test('viento terral / del mar', () => {
  assert.equal(windRelative(180, 0), 'offshore'); // playa mira al norte, viento del sur = terral
  assert.equal(windRelative(10, 0), 'onshore');
  assert.equal(windRelative(90, 0), 'cross');
});

test('los avisos oficiales tienen prioridad', () => {
  const now = { waveHeight: 0.2, wind: 8, airTemp: 26, sst: 23, precipProb: 0 };
  assert.equal(assess('playa', now).level, 'good');
  const a = assess('playa', now, [{ level: 'naranja' }]);
  assert.equal(a.level, 'poor');
  assert.match(a.title, /naranja/);
});

test('sin datos no se inventa valoración', () => {
  assert.equal(assess('playa', null).level, 'none');
  assert.equal(assess('surf', { wind: 10 }).level, 'none');
});

test('buceo nunca afirma visibilidad', () => {
  const a = assess('buceo', { waveHeight: 0.2, curVel: 0.3, wind: 5, sst: 21 });
  assert.ok(a.reasons.some((r) => /Visibilidad submarina: sin datos/.test(r)));
});

test('mareas: detecta pleamar y bajamar', () => {
  const t0 = 1_800_000_000;
  const hours = Array.from({ length: 48 }, (_, i) => ({ t: t0 + i * 3600, seaLevel: Math.sin(i * 2 * Math.PI / 12.42) }));
  const r = tides(hours, t0);
  assert.ok(r.relevant);
  assert.ok(r.next.some((e) => e.type === 'Pleamar') && r.next.some((e) => e.type === 'Bajamar'));
});

test('parser RSS de AEMET (estructura supuesta, ver README)', () => {
  const xml = `<?xml version="1.0" encoding="ISO-8859-15"?><rss><channel><title>AEMET</title>
  <item><title>Aviso de costeros de nivel amarillo. Litoral de Cádiz</title><description><![CDATA[Viento del este fuerza 7 &amp; mar de fondo]]></description><link>https://www.aemet.es/x.xml</link></item>
  <item><title>Aviso de nieblas de nivel amarillo. Bierzo de León</title><description>Visibilidad 200 m</description></item>
  </channel></rss>`;
  const ws = parseRss(xml);
  assert.equal(ws.length, 2);
  assert.equal(ws[0].level, 'amarillo');
  assert.equal(ws[0].phenomenon, 'costeros');
  assert.equal(ws[0].zone, 'Litoral de Cádiz');
  assert.equal(warningsFor(ws, ['cadiz']).length, 1);
  assert.equal(warningsFor(ws, ['huelva']).length, 0);
  const latin = Buffer.from('<?xml version="1.0" encoding="ISO-8859-15"?><t>C\xe1diz</t>', 'latin1');
  assert.match(decodeXml(latin), /Cádiz/);
});

test('surf: 1,5 m es buen tamaño y con aviso se conserva la valoración propia', async () => {
  const { surfSizeLabel } = await import('../public/assess.js');
  assert.equal(surfSizeLabel(1.5).level, 'good');
  const a = assess('surf', { waveHeight: 1.5, wavePeriod: 12, wind: 8 }, [{ level: 'amarillo' }]);
  assert.ok(a.reasons.some((r) => /Sin contar los avisos: buen tamaño/.test(r)));
});

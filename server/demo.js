// MODO DEMOSTRACIÓN (MARCHECK_DEMO=1): genera datos FICTICIOS para probar la interfaz sin conexión.
// Nunca se activa en producción por defecto; la interfaz muestra un aviso visible cuando está activo.
import fs from 'node:fs';
import path from 'node:path';
// Para simular «tierra»: en la demostración, un punto a más de 12 km de todos los lugares destacados no tiene datos de mar.
const DEMO_SEA = (() => { try { return JSON.parse(fs.readFileSync(path.join(process.env.DATA_DIR || 'data', 'catalog.json'), 'utf8')).places; } catch { return []; } })();
const nearSea = (lat, lon) => !DEMO_SEA.length || DEMO_SEA.some((p) => Math.hypot((p.lat - lat) * 111, (p.lon - lon) * 85) < 12);
const rnd = (seed) => { const x = Math.sin(seed) * 10000; return x - Math.floor(x); };

export async function demoBatch(kind, pts) {
  const now = Math.floor(Date.now() / 3600000) * 3600;
  return pts.map((p) => {
    if (kind === 'marine' && !nearSea(p.lat, p.lon)) return { gridLat: p.lat, gridLon: p.lon, series: [], hasData: false };
    const s = Math.round(p.lat * 1000) + Math.round(p.lon * 1000) * 7;
    const atl = p.lon < -5.6 || p.lat > 43;
    const series = [];
    for (let i = -24; i < 72; i++) {
      const t = now + i * 3600, d = (i + 24) / 24;
      if (kind === 'marine') {
        const base = (atl ? 1.1 : 0.35) + rnd(s) * (atl ? 1.4 : 0.6);
        series.push({
          t, waveHeight: +(base * (0.8 + 0.3 * Math.sin(d * 2))).toFixed(2), waveDir: (atl ? 300 : 90) + rnd(s + 1) * 40, wavePeriod: +(atl ? 9 + rnd(s + 2) * 5 : 4 + rnd(s + 2) * 3).toFixed(1),
          swellHeight: +(base * 0.7).toFixed(2), swellDir: atl ? 310 : 100, swellPeriod: atl ? 12 : 6,
          sst: +((p.lat < 30 ? 20 : p.lat > 42.5 ? 14 : 16) + rnd(s + 3) * 2).toFixed(1),
          curVel: +(0.3 + rnd(s + 4) * 1.6).toFixed(2), curDir: rnd(s + 5) * 360,
          seaLevel: +((atl ? 1.4 : 0.12) * Math.sin((t / 3600) * (2 * Math.PI / 12.42) + s)).toFixed(2),
        });
      } else {
        const hour = new Date(t * 1000).getUTCHours();
        series.push({
          t, airTemp: +(12 + (p.lat < 30 ? 7 : 0) + 4 * Math.sin((hour - 9) / 24 * 2 * Math.PI) + rnd(s + 6) * 3).toFixed(1),
          precipProb: Math.round(rnd(s + i) * (atl ? 70 : 30)),
          wind: +(6 + rnd(s + 7) * 40 * (0.7 + 0.3 * Math.sin(d * 3))).toFixed(1), gust: 0, windDir: rnd(s + 8) * 360, weatherCode: 2,
        });
        series[series.length - 1].gust = +(series[series.length - 1].wind * 1.5).toFixed(1);
      }
    }
    return { gridLat: p.lat + 0.02, gridLon: p.lon - 0.02, series, hasData: true };
  });
}

export const DEMO_WARNINGS = [
  { title: 'Aviso de costeros de nivel amarillo. Litoral de Cádiz (DEMOSTRACIÓN)', description: 'Viento del este fuerza 7. Aviso ficticio para pruebas.', level: 'amarillo', phenomenon: 'costeros', zone: 'Litoral de Cádiz', link: 'https://www.aemet.es/es/eltiempo/prediccion/avisos', pubDate: '' },
];

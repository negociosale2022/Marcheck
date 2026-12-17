// Simulador LOCAL de los proveedores de datos, SOLO para pruebas automáticas (no se usa en producción).
// Imita el formato documentado de cada API:
//   /cmems?ds=…                    estado de «Copernicus» (lo consulta server/copernicus/extract.py en modo de prueba,
//                                  que genera datos sintéticos con la misma estructura que Copernicus Marine)
//   /noaa/griddap/ww3_global.json  NOAA WaveWatch III vía ERDDAP (table.columnNames / rows, NaN = null en tierra)
//   /metno/complete               MET Norway Locationforecast 2.0 (GeoJSON, m/s, Expires/Last-Modified, exige User-Agent)
//   /aemet/api/prediccion/especifica/municipio/horaria/{cod} → { estado, datos } y /aemet/datos/{cod} (ISO-8859-15)
//   /sg/v2/weather/point          Stormglass (Authorization; hours[].param.sg; 402 al agotar la cuota)
//   /avisos.xml                   RSS de avisos de AEMET
// Modos por proveedor (cambiables en marcha con /mode?p=om&set=limit): ok | limit (429 + Retry-After) | quota (402) |
//   500 | 502 | 503 | down (502) | timeout (no responde) | slow (responde tras 3 s)
// /calls devuelve el número de peticiones por proveedor y por ubicación (para detectar duplicados).
import http from 'node:http';
const port = Number(process.env.MOCK_PORT || 9911);
const modes = {}; // proveedor → modo
for (const kv of (process.env.MOCK_MODES || '').split(',').filter(Boolean)) { const [k, v] = kv.split('='); modes[k] = v; }
let calls = {}; let perLoc = {}; let maxConcurrent = 0, current = 0;
const count = (p, loc) => { calls[p] = (calls[p] || 0) + 1; if (loc) { const k = `${p}|${loc}`; perLoc[k] = (perLoc[k] || 0) + 1; } };
const fmt = (d) => `${String(d.getUTCHours() + 1).padStart(2, '0')}:00 ${String(d.getUTCDate()).padStart(2, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${d.getUTCFullYear()}`;
const seedOf = (lat, lon) => Math.abs(Math.sin(lat * 12.9898 + lon * 78.233));
const LATENCY = Number(process.env.MOCK_LATENCY_MS || 0);

function failure(res, prov) {
  const m = modes[prov] || 'ok';
  const j = { 'Content-Type': 'application/json' };
  if (m === 'limit') {
    res.writeHead(429, { ...j, 'Retry-After': '30' });
    res.end(JSON.stringify({ errors: { key: 'Rate limit exceeded' } }));
    return true;
  }
  if (m === 'quota') { res.writeHead(402, j); res.end(JSON.stringify({ errors: { key: 'API quota exceeded' } })); return true; }
  if (['500', '502', '503', 'down'].includes(m)) { res.writeHead(m === 'down' ? 502 : Number(m), { 'Content-Type': 'text/html' }); res.end(`<html>${m} error</html>`); return true; }
  if (m === 'timeout') return 'hang';
  return false;
}

// ERDDAP griddap: Var[(t0):1:(last)][(0.0)][(lat)][(lon)] o ventana [(last)][(0.0)][(la0):1:(la1)][(lo0):1:(lo1)]
function erddap(u, res) {
  const qstr = decodeURIComponent(u.search.slice(1));
  const parts = qstr.split(/,(?=[A-Za-z])/);
  const vars = parts.map((x) => x.split('[')[0]);
  const dims = [...parts[0].matchAll(/\[\(([^)]*)\)(?::1:\(([^)]*)\))?\]/g)].map((m) => [m[1], m[2]]);
  const [tdim, , ladim, lodim] = dims;
  const snap = (v) => Math.round(Number(v) * 2) / 2; // malla de 0,5°
  const range = ([a, b]) => { const lo = snap(a), hi = b == null ? lo : snap(b); const out = []; for (let x = lo; x <= hi + 1e-9; x += 0.5) out.push(+x.toFixed(1)); return out; };
  const lats = range(ladim), lons = range(lodim);
  const last = Math.floor(Date.now() / 3600e3) * 3600e3 + 120 * 3600e3;
  const times = tdim[0] === 'last' ? [last] : (() => { const out = []; for (let t = Date.parse(tdim[0]); t <= last; t += 3600e3) out.push(t); return out; })();
  const isLand = (la, lo) => (Math.round(la * 2) + Math.round(lo * 2)) % 3 === 0;
  count('noaa-loc', lats.length === 1 && lons.length === 1 ? `${lats[0]},${lons[0]}` : null);
  const rows = [];
  for (const t of times) for (const la of lats) for (const lo of lons) {
    const sd = seedOf(la, lo);
    const v = { Thgt: +(0.6 + sd * 2).toFixed(2), Tper: +(7 + sd * 6).toFixed(1), Tdir: Math.round(sd * 360), shgt: +(0.4 + sd).toFixed(2), sper: +(9 + sd * 4).toFixed(1), sdir: Math.round(sd * 300) };
    rows.push([new Date(t).toISOString().replace('.000', ''), 0, la, lo, ...vars.map((n) => (isLand(la, lo) ? null : v[n] ?? null))]);
  }
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ table: { columnNames: ['time', 'depth', 'latitude', 'longitude', ...vars], columnTypes: [], columnUnits: [], rows } }));
}

function metno(u, req, res) {
  if (!req.headers['user-agent'] || /^node$|undici/i.test(req.headers['user-agent'])) { res.writeHead(403); res.end('Forbidden: identify yourself'); return; }
  const lat = Number(u.searchParams.get('lat')), lon = Number(u.searchParams.get('lon'));
  if (/\.\d{5,}/.test(u.searchParams.get('lat')) || /\.\d{5,}/.test(u.searchParams.get('lon'))) { res.writeHead(403); res.end('too many decimals'); return; }
  count('metno-loc', `${lat},${lon}`);
  const lastMod = new Date(Math.floor(Date.now() / 3600e3) * 3600e3).toUTCString();
  if (req.headers['if-modified-since'] === lastMod) { res.writeHead(304, { Expires: new Date(Date.now() + Number(process.env.MOCK_METNO_EXPIRES_S || 1800) * 1000).toUTCString(), 'Last-Modified': lastMod }); res.end(); return; }
  const seed = seedOf(lat, lon), t0 = Math.floor(Date.now() / 3600e3) * 3600e3;
  const ts = Array.from({ length: 60 }, (_, i) => {
    const t = t0 + i * 3600e3;
    return { time: new Date(t).toISOString().replace('.000', ''), data: { instant: { details: { air_temperature: +(16 + 4 * Math.sin(t / 13751e3)).toFixed(1), wind_speed: +(2 + seed * 7).toFixed(1), wind_speed_of_gust: +(4 + seed * 10).toFixed(1), wind_from_direction: Math.round(seed * 359), relative_humidity: 70 } }, next_1_hours: { summary: { symbol_code: 'fair_day' }, details: { precipitation_amount: 0 } } } };
  });
  res.writeHead(200, { 'Content-Type': 'application/json', Expires: new Date(Date.now() + Number(process.env.MOCK_METNO_EXPIRES_S || 1800) * 1000).toUTCString(), 'Last-Modified': lastMod });
  res.end(JSON.stringify({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat, 0] }, properties: { meta: { updated_at: new Date(t0).toISOString(), units: { wind_speed: 'm/s' } }, timeseries: ts } }));
}

function latin1(str) { return Buffer.from(str, 'latin1'); }
function aemet(u, req, res) {
  const m = /horaria\/(\d{5})$/.exec(u.pathname);
  if (m) {
    if (!req.headers.api_key) { res.writeHead(401); res.end(latin1(JSON.stringify({ descripcion: 'API key invalido', estado: 401 }))); return; }
    count('aemet-loc', m[1]);
    res.writeHead(200, { 'Content-Type': 'application/json;charset=ISO-8859-15' });
    res.end(latin1(JSON.stringify({ descripcion: 'exito', estado: 200, datos: `http://localhost:${port}/aemet/datos/${m[1]}`, metadatos: '' })));
    return;
  }
  const code = u.pathname.split('/').pop();
  const now = new Date(), days = [0, 1, 2].map((d) => new Date(Date.now() + d * 86400e3));
  const ymd = (d) => new Intl.DateTimeFormat('sv-SE', { timeZone: /^(35|38)/.test(code) ? 'Atlantic/Canary' : 'Europe/Madrid' }).format(d);
  const H = Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0'));
  const dia = days.map((d) => ({
    fecha: ymd(d) + 'T00:00:00',
    temperatura: H.map((h) => ({ value: String(15 + (+h % 7)), periodo: h })),
    probPrecipitacion: ['0208', '0814', '1420', '2002'].map((p) => ({ value: '10', periodo: p })),
    vientoAndRachaMax: H.flatMap((h) => [{ direccion: ['NE'], velocidad: ['18'], periodo: h }, { value: '31', periodo: h }]),
  }));
  res.writeHead(200, { 'Content-Type': 'text/plain;charset=ISO-8859-15' });
  res.end(latin1(JSON.stringify([{ origen: { productor: 'Agencia Estatal de Meteorología - AEMET' }, elaborado: now.toISOString(), nombre: 'Pájara', provincia: 'Las Palmas', prediccion: { dia }, id: code }])));
}

function stormglass(u, req, res) {
  if (!req.headers.authorization) { res.writeHead(403, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ errors: { key: 'API key is invalid' } })); return; }
  const lat = Number(u.searchParams.get('lat')), lng = Number(u.searchParams.get('lng')), seed = seedOf(lat, lng);
  count('sg-loc', `${lat},${lng}`);
  const start = Number(u.searchParams.get('start')) * 1000, end = Number(u.searchParams.get('end')) * 1000;
  const hours = [];
  for (let t = Math.ceil(start / 3600e3) * 3600e3; t <= end; t += 3600e3) {
    hours.push({ time: new Date(t).toISOString().replace('.000Z', '+00:00'), waveHeight: { sg: +(0.5 + seed).toFixed(2) }, waveDirection: { sg: 300 }, wavePeriod: { sg: 9.5 }, swellHeight: { sg: 0.6 }, swellDirection: { sg: 310 }, swellPeriod: { sg: 11 }, waterTemperature: { sg: 19.4 }, currentSpeed: { sg: 0.2 }, currentDirection: { sg: 45 } });
  }
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ hours, meta: { cost: 1, dailyQuota: 500, lat, lng, requestCount: calls.sg || 0 } }));
}

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/calls') { res.end(JSON.stringify({ ...calls, maxConcurrent, perLocMax: Math.max(0, ...Object.values(perLoc)), perLoc: u.searchParams.has('detail') ? perLoc : undefined })); return; }
  if (u.pathname === '/reset') { calls = {}; perLoc = {}; maxConcurrent = 0; res.end('ok'); return; }
  if (u.pathname === '/mode') { const p = u.searchParams.get('p') || 'cmems'; const v = u.searchParams.get('set') || 'ok'; if (v === 'clear') delete modes[p]; else modes[p] = v; res.end(JSON.stringify(modes)); return; }
  // «Copernicus»: el extractor en modo de prueba pregunta aquí si debe funcionar o fallar (y se cuenta cada apertura)
  if (u.pathname === '/cmems') {
    const glo = (u.searchParams.get('ds') || '').includes('_glo_'), k = glo ? 'cmems-glo' : 'cmems-ibi';
    count(k); res.end(modes[k] || modes.cmems || 'ok'); return;
  }
  if (u.pathname === '/avisos.xml') {
    count('rss');
    const now = new Date(), later = new Date(Date.now() + 6 * 3600e3), d2 = new Date(Date.now() + 48 * 3600e3), d2e = new Date(Date.now() + 60 * 3600e3);
    const item = (t, d) => `<item><title>${t}</title><description>${d}</description><link>https://www.aemet.es/documentos_d/eltiempo/prediccion/avisos/cap/x.xml</link><pubDate>${now.toUTCString()}</pubDate></item>`;
    res.writeHead(200, { 'Content-Type': 'application/rss+xml; charset=UTF-8' });
    res.end(`<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>AEMET - Avisos de fenómenos meteorológicos adversos - España</title>
${item('Aviso. Nivel amarillo. Costeros. Fuerteventura', `Aviso de costeros de nivel amarillo de ${fmt(new Date(Date.now() - 3600e3))} CET (UTC+1) a ${fmt(later)} CET (UTC+1).`)}
${item('Aviso. Nivel naranja. Costeros. Noroeste de A Coruña', `Aviso de costeros de nivel naranja de ${fmt(d2)} CET (UTC+1) a ${fmt(d2e)} CET (UTC+1).`)}
${item('Aviso. Nivel amarillo. Nevadas. Ibérica de Burgos', `Aviso de acumulación de nieve en 24 horas de nivel amarillo de ${fmt(now)} CET (UTC+1) a ${fmt(later)} CET (UTC+1).`)}
</channel></rss>`);
    return;
  }
  const prov = u.pathname.split('/')[1];
  const base = { metno: 'metno', aemet: 'aemet', sg: 'sg', noaa: 'noaa' }[prov];
  if (!base) { res.writeHead(404); res.end(); return; }
  count(base);
  current++; maxConcurrent = Math.max(maxConcurrent, current);
  res.on('close', () => current--);
  if (LATENCY) await new Promise((r) => setTimeout(r, LATENCY));
  const f = failure(res, base);
  if (f === 'hang') return; // no responde nunca: el cliente debe cortar por tiempo
  if (f) return;
  if ((modes[base] || 'ok') === 'slow') await new Promise((r) => setTimeout(r, 3000));
  if (base === 'noaa') return erddap(u, res);
  if (base === 'metno') return metno(u, req, res);
  if (base === 'aemet') return aemet(u, req, res);
  if (base === 'sg') return stormglass(u, req, res);
}).listen(port, () => console.log('simulador en', port));

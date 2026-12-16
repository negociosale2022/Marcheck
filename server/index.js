// Servidor HTTP de MARCHECK (Node 20+, sin dependencias).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { config } from './config.js';
import * as svc from './service.js';

const PUBLIC = new URL('../public/', import.meta.url).pathname;
// Detrás del proxy del proveedor de alojamiento, la IP real es la que añade ese proxy (la última de X-Forwarded-For).
// TRUST_PROXY_HOPS=0 si el servidor está expuesto directamente.
const HOPS = Number(process.env.TRUST_PROXY_HOPS ?? (process.env.NODE_ENV === 'production' ? 1 : 0));
function clientIp(req) {
  const xff = String(req.headers['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean);
  return (HOPS > 0 && xff.length ? xff[Math.max(0, xff.length - HOPS)] : req.socket.remoteAddress) || '';
}
// Dirección pública de la web (para SEO): SITE_URL, o la del propio dominio que recibe la visita
function siteUrl(req) {
  if (config.siteUrl) return config.siteUrl;
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0] || (req.socket.encrypted ? 'https' : 'http');
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost').split(',')[0].replace(/[^a-z0-9.:-]/gi, '');
  return `${proto}://${host}`;
}
const SECURITY = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'geolocation=(), camera=(), microphone=(), payment=()',
  'X-Frame-Options': 'DENY',
};
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self' https://photon.komoot.io; manifest-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'";
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.xml': 'application/xml; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.jpg': 'image/jpeg' };

// Compresión gzip para conexiones móviles lentas (JSON, HTML, CSS y JS)
const gzipOk = (res) => /\bgzip\b/.test(res.req?.headers['accept-encoding'] || '');
function send(res, code, body, headers = {}) {
  let buf = Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  const h = { 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff', Vary: 'Accept-Encoding', ...headers };
  if (buf.length > 1024 && gzipOk(res)) { buf = zlib.gzipSync(buf, { level: 6 }); h['Content-Encoding'] = 'gzip'; }
  h['Content-Length'] = buf.length;
  res.writeHead(code, h); res.end(buf);
}
// Archivos de la aplicación: en memoria, comprimidos una vez y con ETag (respuesta 304 si no han cambiado)
const fileCache = new Map();
function loadStatic(file) {
  const st = fs.statSync(file); const hit = fileCache.get(file);
  if (hit && hit.mtime === st.mtimeMs) return hit;
  const raw = fs.readFileSync(file); const ext = path.extname(file);
  const compressible = ['.html', '.js', '.css', '.json', '.svg', '.webmanifest'].includes(ext);
  const entry = { mtime: st.mtimeMs, raw, gz: compressible ? zlib.gzipSync(raw, { level: 9 }) : null, etag: '"' + crypto.createHash('sha1').update(raw).digest('base64url').slice(0, 20) + '"', ext };
  fileCache.set(file, entry); return entry;
}

const STARTED = Date.now();
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Método no permitido' }, { Allow: 'GET, HEAD' });
    if (p === '/api/places') return send(res, 200, { places: svc.summaries(), status: svc.status() }, { 'Cache-Control': 'public, max-age=120' });
    if (p.startsWith('/api/place/')) {
      const v = svc.placeView(decodeURIComponent(p.slice(11)));
      return v ? send(res, 200, v, { 'Cache-Control': 'public, max-age=120' }) : send(res, 404, { error: 'Lugar no encontrado' });
    }
    if (p === '/api/point') {
      const lat = Number(url.searchParams.get('lat')), lon = Number(url.searchParams.get('lon'));
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return send(res, 400, { error: 'Coordenadas no válidas' });
      if (!svc.inSpain(lat, lon)) return send(res, 400, { error: 'MARCHECK cubre la costa de España. Toca un punto del mar cerca de la costa española.' });
      if (svc.rateLimited(clientIp(req))) return send(res, 429, { error: 'Demasiadas consultas seguidas. Espera un minuto.' });
      const nm = url.searchParams.get('name');
      const cut = (k) => (url.searchParams.get(k) || '').slice(0, 120);
      // Nombre y municipio de un resultado de OpenStreetMap elegido por el usuario (se muestran como texto, nunca como HTML)
      const meta = nm ? { id: 'osm-live', name: cut('name'), muni: cut('muni'), prov: cut('prov'), ccaa: cut('ccaa'), type: ['playa', 'cala', 'puerto', 'zona-bano', 'punto', 'lugar'].includes(cut('type')) ? cut('type') : 'playa', src: ['osm-live', 'coords', 'town'].includes(cut('src')) ? cut('src') : 'osm-live', alt: [] } : null;
      const v = await svc.pointView(lat, lon, meta);
      return send(res, v.unavailable ? 503 : 200, v, { 'Cache-Control': 'public, max-age=300' });
    }
    if (p === '/api/search') {
      const q = url.searchParams.get('q') || '';
      const f = { ccaa: url.searchParams.get('ccaa') || '', prov: url.searchParams.get('prov') || '', island: url.searchParams.get('island') || '' };
      return send(res, 200, { results: svc.searchPlaces(q.slice(0, 80), f, 20), localities: svc.searchLocalities(q.slice(0, 80), f, 6) }, { 'Cache-Control': 'public, max-age=600' });
    }
    if (p === '/api/filters') return send(res, 200, svc.filterLists(), { 'Cache-Control': 'public, max-age=3600' });
    if (p === '/api/nearby') {
      const lat = Number(url.searchParams.get('lat')), lon = Number(url.searchParams.get('lon'));
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return send(res, 400, { error: 'Coordenadas no válidas' });
      return send(res, 200, { results: svc.nearbyPlaces(lat, lon, 12, 15) });
    }
    if (p.startsWith('/api/beach/')) {
      if (svc.rateLimited(clientIp(req))) return send(res, 429, { error: 'Demasiadas consultas seguidas. Espera un minuto.' });
      const v = await svc.beachView(decodeURIComponent(p.slice(11)));
      if (!v) return send(res, 404, { error: 'Playa no encontrada en el catálogo' });
      return send(res, v.unavailable ? 503 : 200, v, { 'Cache-Control': 'public, max-age=300' });
    }
    if (p === '/api/status') return send(res, 200, svc.status(), { 'Cache-Control': 'no-store' });
    if (p === '/healthz') return send(res, 200, { ok: true });
    if (p.startsWith('/api/')) return send(res, 404, { error: 'Ruta de la API no encontrada' });

    // SEO: robots.txt y sitemap.xml con la dirección pública real
    const base = siteUrl(req);
    if (p === '/robots.txt') return send(res, 200, `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${base}/sitemap.xml\n`, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
    if (p === '/sitemap.xml') {
      const day = new Date(STARTED).toISOString().slice(0, 10);
      return send(res, 200, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${base}/</loc><lastmod>${day}</lastmod><changefreq>hourly</changefreq><priority>1.0</priority></url>\n</urlset>\n`, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
    }

    // Archivos estáticos. Las rutas que no existen devuelven 404 (no la portada), como esperan los buscadores.
    const rel = p === '/' ? 'index.html' : p.replace(/^\/+/, '');
    const file = path.normalize(path.join(PUBLIC, rel));
    if (!file.startsWith(PUBLIC)) return send(res, 403, { error: 'Prohibido' });
    let status = 200, f;
    if (fs.existsSync(file) && fs.statSync(file).isFile() && !path.basename(file).startsWith('.')) f = loadStatic(file);
    else { status = 404; f = loadStatic(path.join(PUBLIC, '404.html')); }
    const isHtml = f.ext === '.html';
    const cc = status === 404 ? 'no-store' : isHtml || path.basename(file) === 'sw.js' ? 'no-cache' : (p.startsWith('/icons/') ? 'public, max-age=604800' : 'public, max-age=300');
    const h = { ...SECURITY, 'Content-Type': TYPES[f.ext] || 'application/octet-stream', 'Cache-Control': cc, Vary: 'Accept-Encoding' };
    if (isHtml) h['Content-Security-Policy'] = CSP;
    if (base.startsWith('https://')) h['Strict-Transport-Security'] = 'max-age=31536000';
    if (isHtml && status === 200) {
      // La portada lleva la dirección pública en las etiquetas canónica y Open Graph
      const gsv = (process.env.GOOGLE_SITE_VERIFICATION || '').replace(/[^\w-]/g, '');
      const html = Buffer.from(f.raw.toString('utf8').replaceAll('__SITE_URL__', base)
        .replace('<!--google-site-verification-->', gsv ? `<meta name="google-site-verification" content="${gsv}">` : ''));
      const body = gzipOk(res) ? (h['Content-Encoding'] = 'gzip', zlib.gzipSync(html)) : html;
      h['Content-Length'] = body.length; res.writeHead(200, h); return res.end(req.method === 'HEAD' ? undefined : body);
    }
    if (status === 200) { h.ETag = f.etag; if (req.headers['if-none-match'] === f.etag) { res.writeHead(304, h); return res.end(); } }
    const body = f.gz && gzipOk(res) ? (h['Content-Encoding'] = 'gzip', f.gz) : f.raw;
    h['Content-Length'] = body.length; res.writeHead(status, h); res.end(req.method === 'HEAD' ? undefined : body);
  } catch (e) {
    console.error(e);
    send(res, 500, { error: 'Error interno' });
  }
});

// Seguridad: el modo demostración (datos ficticios) nunca puede arrancar en producción
if (config.demo && process.env.NODE_ENV === 'production') {
  console.error('ERROR: MARCHECK_DEMO=1 no está permitido con NODE_ENV=production. La web pública solo muestra datos reales.');
  process.exit(1);
}
svc.start();
server.listen(config.port, () => console.log(`MARCHECK escuchando en http://localhost:${config.port}${config.demo ? '  [MODO DEMOSTRACIÓN: datos ficticios]' : ''}`));

// MARCHECK — service worker (PWA).
// · La aplicación (HTML, CSS, JS, iconos) se guarda para abrir al instante y funcionar sin conexión.
// · Los datos (/api/...) siempre se piden primero a la red. Solo si no hay conexión se usa la última copia guardada;
//   cada respuesta lleva su hora de obtención, y la ficha muestra su antigüedad. Nunca se presentan datos viejos como nuevos.
const VERSION = 'marcheck-v2.3.0';
const SHELL = `${VERSION}-app`;
const DATA = 'marcheck-datos';
const FONTS = 'marcheck-fuentes';
const ASSETS = ['/', '/styles.css', '/app.js', '/search.js', '/assess.js', '/fishing.js', '/manifest.webmanifest',
  '/icons/icon-192.png', '/icons/icon-512.png', '/icons/maskable-512.png', '/icons/apple-touch-icon.png', '/icons/favicon-32.png'];
const API_TIMEOUT_MS = 9000;
const MAX_DATA_ENTRIES = 80;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('marcheck-v') && k !== SHELL) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function trim(cacheName, max) {
  const c = await caches.open(cacheName); const keys = await c.keys();
  for (let i = 0; i < keys.length - max; i++) await c.delete(keys[i]);
}

// Datos: red primero. La petición NUNCA se corta: el servidor puede tardar (arranque del alojamiento gratuito,
// consulta a los proveedores con reintentos). Solo si hay una copia guardada y la red tarda más de API_TIMEOUT_MS,
// se muestra esa copia marcada como tal; si la red falla del todo, la copia o un aviso de «sin conexión».
const marked = async (hit, why = '1') => { const h = new Headers(hit.headers); h.set('X-Marcheck-Offline', why); return new Response(await hit.blob(), { status: hit.status, headers: h }); };
async function networkFirst(req) {
  const cache = await caches.open(DATA);
  const net = fetch(req).then((res) => {
    if (res.ok) { cache.put(req, res.clone()); trim(DATA, MAX_DATA_ENTRIES); return res; }
    // 5xx que no es nuestro (p. ej. la página «502 Bad Gateway» de Render mientras se reinicia): se trata como fallo
    // de red para servir la copia guardada o un aviso en JSON que la aplicación entiende y reintenta.
    if (res.status >= 500 && !/json/i.test(res.headers.get('content-type') || '')) throw new Error('servidor ' + res.status);
    return res;
  });
  const hit = await cache.match(req);
  try {
    if (!hit) return await net;
    const slow = new Promise((r) => setTimeout(() => r('lento'), API_TIMEOUT_MS));
    const first = await Promise.race([net, slow]);
    return first === 'lento' ? marked(hit, 'slow') : first;
  } catch {
    if (hit) return marked(hit);
    if (self.navigator && self.navigator.onLine === false) return new Response(JSON.stringify({ unavailable: true, offline: true, error: 'Sin conexión y sin datos guardados para esta consulta.' }), { status: 503, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
    return new Response(JSON.stringify({ unavailable: true, retry: true, error: 'El servidor de MARCHECK no responde en este momento (se está iniciando o reiniciando).' }), { status: 503, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
  }
}

// Aplicación: copia guardada al instante y actualización en segundo plano.
async function staleWhileRevalidate(req, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req, { ignoreSearch: req.mode === 'navigate' });
  const net = fetch(req).then((res) => { if (res.ok) cache.put(req.mode === 'navigate' ? '/' : req, res.clone()); return res; }).catch(() => null);
  return hit || (await net) || (req.mode === 'navigate' ? cache.match('/') : Response.error());
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    if (url.pathname.startsWith('/api/')) return e.respondWith(networkFirst(req));
    if (url.pathname === '/sw.js' || url.pathname === '/healthz') return;
    return e.respondWith(staleWhileRevalidate(req, SHELL));
  }
  if (/fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) {
    e.respondWith(caches.open(FONTS).then(async (c) => (await c.match(req)) || fetch(req).then((r) => { c.put(req, r.clone()); return r; })));
  }
});

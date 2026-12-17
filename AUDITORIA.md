> **Nota (v2.1):** esta auditoría es de la versión 1.9. Desde la 2.1 MARCHECK no usa Open-Meteo; ver `PROVEEDORES.md` y `PRUEBAS.md` para el sistema de datos actual.

# MARCHECK v1.9 · Auditoría previa a la publicación

Revisión hecha sobre la v1.8 (última versión entregada). Sin rediseñar la aplicación, sin quitar funciones y sin cambiar el catálogo (5.025 lugares + 4.966 localidades).

## Cómo se ha comprobado

El servidor se ha ejecutado **en modo producción** (`NODE_ENV=production`, sin datos de demostración) contra un **simulador local** de Open-Meteo y del RSS de AEMET (`test/mock/upstream.mjs`), que reproduce sus formatos reales: varias ubicaciones por petición, horas en formato unix y avisos con el formato real de AEMET («Aviso. Nivel naranja. Costeros. Noroeste de A Coruña» + periodo de validez). Desde el entorno de trabajo no se puede llegar a los servidores reales de Open-Meteo, AEMET ni Photon, así que **la primera conexión real se produce al publicar**: el paso «Comprobación rápida» de PUBLICAR.md lo verifica en un minuto.

Pruebas automáticas: `npm test` → **37 de 37 correctas** (lógica, buscador, catálogo, pesca, avisos y servidor). Pruebas en navegador: `test/ui/prod_audit.py`, `test/ui/audit2.py` (17 tamaños de iPhone, Android y tablet, en vertical y horizontal), `test/ui/pwa_test.py`.

## Resultado por punto

| # | Punto | Resultado |
|---|---|---|
| 1 | Buscador publicado | ✔ Catálogo del servidor + localidades + búsqueda en vivo de OpenStreetMap (Photon). Cofete, La Turbia, Riazor, Es Trenc, Bolonia, Benijo, Playa del Silencio, Punta Jandía y Las Canteras encontrados. |
| 2 | Consultas meteorológicas | ✔ Lugares destacados, playas del catálogo, localidades, «¿No encuentras tu playa?» por municipio y por coordenadas. |
| 3 | Cuatro modalidades | ✔ Playa, Surf, Pesca y Buceo en portada y en ficha, desde la barra inferior y desde los botones de escritorio. |
| 4 | Actualización automática | ✔ El servidor vuelve a pedir tiempo, mar y avisos por sí solo (prueba con intervalos cortos); la web refresca cada 10 minutos. |
| 5 | Móvil y PWA | ✔ 17 tamaños sin desplazamiento horizontal ni botones pequeños; service worker activo, instalable, funciona sin conexión marcando los datos guardados. |
| 6 | Errores JS y rutas inexistentes | ✔ 0 errores de JavaScript; ninguna petición de la web a rutas inexistentes. |
| 7 | Sin datos ficticios | ✔ El modo demostración **no puede arrancar** con `NODE_ENV=production` (el servidor se detiene con un error). |
| 8 | Catálogo y búsquedas | ✔ 5.025 lugares + 4.966 localidades cargados en la versión publicada (antes no, ver error 1). |

## Errores encontrados y corregidos

1. **Grave · El catálogo no se publicaba completo.** El `Dockerfile` solo copiaba `data/catalog.json` (85 lugares destacados): en Internet faltaban las 4.940 playas y calas del catálogo y las 4.966 localidades, y búsquedas como «Punta Jandía» o «La Turbia» no habrían funcionado. → Ahora copia `catalog.json`, `beaches.json` y `localities.json`.
2. **Grave · Avisos de AEMET mal interpretados.** El formato real del RSS es «Aviso. Nivel X. Fenómeno. Zona»: el fenómeno («costeros», «viento»…) no se leía, y **un aviso previsto para pasado mañana se trataba como si estuviera en vigor**, cambiando la valoración de hoy. → Se lee el fenómeno y el periodo de validez; solo los avisos **en vigor** cambian la valoración; los **previstos** se muestran aparte con su fecha («Previsto desde el jue 18, 06:00») y los **caducados** se ocultan.
3. **Rutas inexistentes devolvían la portada con código 200** (también `/robots.txt`, `/sitemap.xml`, `/favicon.ico` y `/api/…` inexistentes). Google lo trata como contenido duplicado. → Ahora: página 404 propia, 404 en JSON para la API, `favicon.ico` real.
4. **Límite de consultas por usuario mal calculado detrás del proxy del alojamiento**: se tomaba la primera IP de `X-Forwarded-For`, que el propio usuario puede inventar. → Se usa la IP que añade el proxy de confianza (`TRUST_PROXY_HOPS`).
5. **El modo demostración podía activarse por error en la web pública.** → Bloqueado en producción.
6. **Faltaban cabeceras de seguridad.** → Content-Security-Policy, HSTS (con https), Referrer-Policy, Permissions-Policy, X-Frame-Options. El HTML ya no tiene código JavaScript en línea (la carga de tipografías se hace desde `app.js`).
7. **Métodos HTTP no previstos** (POST, PUT…) se respondían como GET. → 405.
8. **Botón de aviso de la ficha de 41 px de alto** (menos de lo recomendado para el dedo). → 48 px.
9. **Imagen del contenedor ejecutándose como administrador (root).** → Usuario sin privilegios `node`.

## SEO y archivos de publicación añadidos

- `/robots.txt` y `/sitemap.xml` generados por el servidor con la dirección pública (`SITE_URL` o el dominio que recibe la visita).
- Título y descripción orientados a búsquedas, `canonical`, Open Graph y Twitter (imagen `og-image.jpg` de 1200 × 630), datos estructurados `WebApplication` (JSON-LD), `noscript`, verificación de Google Search Console por variable de entorno (`GOOGLE_SITE_VERIFICATION`).
- `Dockerfile`, `.dockerignore`, `render.yaml` (Render, plan gratuito), `.env.example`, `.gitignore`, `PUBLICAR.md`.

## Limitaciones conocidas (no son errores)

- **Una sola página indexable.** Las fichas de cada playa se abren dentro de la aplicación y no tienen dirección propia, así que Google indexa la portada, no cada playa. Crear páginas por playa sería una ampliación, no una corrección.
- **Plan gratuito de Render:** se duerme tras 15 minutos sin visitas; la siguiente visita tarda alrededor de un minuto.
- **Open-Meteo gratuito:** solo uso no comercial, menos de 10.000 consultas al día. MARCHECK se queda por debajo (≈ 2.700 al día para los destacados + un máximo diario configurable para el resto).
- **Photon (búsqueda en vivo de OSM)** es un servicio público de komoot sin garantías; si falla, el buscador sigue funcionando con el catálogo propio.
- `dist/MARCHECK.html` (archivo único) sigue funcionando como antes, pero no es la versión a publicar: en él los avisos de AEMET pueden quedar bloqueados por el navegador y no se puede instalar como aplicación.
- No se ha podido construir la imagen Docker en el entorno de trabajo (sin servicio Docker); se ha simulado copiando exactamente los mismos archivos y arrancando el servidor. Render la construye al publicar.

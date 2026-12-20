> **v2.2 (18-12-2026):** las pruebas de la corrección de los reinicios en Render están en `DIAGNOSTICO.md`. `npm test`: **65 de 65**.

# MARCHECK v2.1 (sin Open-Meteo): pruebas realizadas y resultados

**Cuándo y dónde:** 17 de diciembre de 2026, en el entorno de desarrollo (2 núcleos de CPU).

**Con qué datos:** este entorno no tiene acceso a las APIs reales. Los proveedores se sustituyen por el simulador `test/mock/upstream.mjs`, que reproduce el formato documentado de cada uno:
- **MET Norway:** GeoJSON en m/s, `Expires`, 403 sin User-Agent.
- **AEMET OpenData:** dos pasos, ISO-8859-15, horas locales.
- **NOAA ERDDAP:** `table.columnNames/rows`, `null` en tierra.
- **Stormglass.**

**Copernicus** se prueba con su **lector real** (`server/copernicus/extract.py`). Lo único que cambia es que, en lugar de abrir los datos remotos, genera un conjunto sintético con la misma estructura: mismas variables, celdas de tierra sin datos, medias horarias a la media hora y oleaje global cada 3 h. El simulador puede hacer fallar cada proveedor en cualquier momento con 429 + `Retry-After`, 402, 500, 502, 503, caída o falta de respuesta.

> **No he podido comprobar aquí:** las respuestas reales de los servidores (la «Primera comprobación» de `ACTUALIZAR.md` lo verifica en 10 minutos), los registros de tu cuenta de Render ni la construcción en Render, porque Docker Hub está bloqueado en este entorno (ver apartado 5).

## 1. Pruebas automáticas: `npm test` → **62 de 62 superadas** (varias ejecuciones seguidas)

| Prueba | Resultado |
|---|---|
| Clasificación de 429, 402, 500, 502, 503, 404 y tiempos de espera; `Retry-After` en segundos y como fecha | ✔ |
| Reintentos solo en errores transitorios; **nunca en 429** | ✔ |
| Circuit breaker: 429 lo abre respetando `Retry-After`; 3 fallos seguidos lo abren; luego una sola petición de prueba | ✔ |
| **Copernicus (lector real):** celda de mar más cercana, corrientes en km/h y dirección, medias horarias alineadas, **marea solo con IBI** (el modelo global no la incluye y no se usa) | ✔ |
| **NOAA:** oleaje sí; agua, corrientes y mareas vacías; longitudes 0–360 convertidas | ✔ |
| MET Norway: m/s → km/h; **probabilidad de lluvia vacía** (no inventada) | ✔ |
| AEMET: horas locales de la península y de Canarias, racha y lluvia por tramos | ✔ |
| 500 usuarios piden la misma playa a la vez → **1 consulta** | ✔ |
| Ningún proveedor responde → última copia **con su hora real**; sin copia, «Sin datos» | ✔ |
| La malla costera (614 ubicaciones) se completa sola, sin ubicaciones pedidas dos veces | ✔ |
| **Cuatro modos** con datos del catálogo, **sin consultas nuevas** a proveedores. Variables: oleaje (altura, dirección, periodo), agua, viento, rachas, dirección, temperatura, **mareas** y **corrientes** | ✔ |
| **Copernicus IBI caído → Copernicus global** (mareas «Sin datos») | ✔ |
| **Copernicus entero caído → NOAA** (solo oleaje; lo demás «Sin datos»; distancia indicada) | ✔ |
| **MET Norway con 429 → AEMET**, que sí da la probabilidad de lluvia; a MET no se le vuelve a llamar | ✔ |
| Todo caído → respuesta 503 con el motivo, sin cifras; el catálogo sigue mostrando su última copia y su antigüedad | ✔ |
| Copernicus no responde (tiempo de espera) → alternativo | ✔ |
| 300 personas abren la misma zona nueva a la vez → **1 consulta** por proveedor | ✔ |
| Límite por usuario (60/min) → 429 con `Retry-After` | ✔ |
| **Las claves** (incluida la contraseña de Copernicus) no aparecen en la API, la página, los scripts ni los registros | ✔ |
| **Ninguna referencia a Open-Meteo** en la API, la página ni los scripts; la CSP impide que el navegador llame a cualquier proveedor | ✔ |
| Catálogo de 5.025 lugares (Cofete, Punta Jandía, La Turbia…), buscador, avisos, valoraciones, pesca, SEO, seguridad y modo demostración bloqueado en producción | ✔ |

## 2. Prueba de carga (`test/load/loadtest.mjs`)

Cada usuario simulado tiene su propia IP:
1. Abre la portada y el listado de destacados.
2. Hace una búsqueda.
3. Abre 2–3 fichas.
4. Uno de cada diez consulta una zona nueva por coordenadas.

Cada respuesta de los proveedores simulados tarda 150 ms.

| Escenario | Usuarios (a la vez) | Peticiones | Peticiones/s | p50 / p95 / p99 | Errores | Consultas a proveedores |
|---|---|---|---|---|---|---|
| Todo funciona | 3.000 (300) | 16.800 | 1.145 | 55 / 205 / 4.905 ms | **0** | MET 82 · Copernicus ~10 procesos |
| **Todo funciona** | **10.000 (500)** | **56.000** | **3.240** | **129 / 215 / 296 ms** | **0** | MET 82 · Copernicus ~6 procesos |
| Copernicus caído | 3.000 (300) | 16.800 | 1.164 | 50 / 204 / 9.199 ms | **0** | NOAA 19 (Copernicus, en pausa tras los primeros fallos) |
| Todo caído | 3.000 (300) | 16.800 | 1.170 | 45 / 209 / 9.434 ms | 0 inesperados | 29 en total |

**Detalles:**
- **Peticiones duplicadas:** la ubicación más repetida se pidió **1 vez** en todos los escenarios.
- **Con todo caído:** las 7.500 fichas del catálogo se sirvieron con su última previsión y su antigüedad. Las 293 zonas nuevas sin copia respondieron «Sin datos» con el motivo.
- **Memoria máxima de Node.js:** 253–276 MB.
- **Proceso de Copernicus:** 182 MB con 200 puntos (datos sintéticos; con los reales puede ser algo más). Ver la advertencia sobre Render Starter en `PROVEEDORES.md`.
- **CPU:** 0,08–0,3 ms por petición.
- **Registro:** 0 errores, 6–10 líneas en total.
- **Por qué el p99 es alto:** son **zonas nuevas fuera del catálogo**. Esperan a que termine el proceso de Copernicus (uno cada vez) y, si pasan 12 s, la ficha lo dice y se completa al reintentar. Las fichas del catálogo no esperan nunca.

### Con la CPU limitada, para imitar Render

| CPU | Usuarios (a la vez) | Peticiones/s | p50 / p95 / p99 | Errores |
|---|---|---|---|---|
| 0,5 (≈ Starter) | 2.000 (100) | 641 | 21 / 147 / 5.108 ms | 0 |
| 0,1 (≈ Free) | 2.000 (100) | 295 | 215 / 589 / 1.078 ms | 0 |

100.000 visitas al día son ≈ 6,5 peticiones/s de media.

Estas cifras imitan una CPU fraccionada pausando el proceso, así que **no son una medición en Render**. Lo que sí está demostrado aquí es que 10.000 usuarios simulados no generaron errores ni consultas repetidas.

## 3. Móvil y escritorio (Playwright con Chromium, servidor en producción)

- **iPhone** (vertical y horizontal), **Android** (vertical y horizontal) y **escritorio**, × los 4 modos: **20 de 20** fichas con datos, sin desbordamiento, **0 llamadas del navegador a proveedores** y 0 errores de JavaScript.
- **Auditoría completa:** búsquedas, fichas de los cuatro modos, 8 de 8 apartados, avisos, **mareas** (pleamar y bajamar desde Copernicus IBI), coordenadas, service worker, robots, sitemap y 404. El único host externo es Photon, la búsqueda de OpenStreetMap.
- **PWA:** instalable; sin conexión muestra la última copia, marcada como tal.
- **En pantalla:**
  - «Fuentes» dice «Mar: Copernicus Marine (modelo IBI) · Tiempo: MET Norway», con la mención «Generado con información del Servicio Marino Copernicus de la UE».
  - Con Copernicus caído dice «Mar: NOAA WaveWatch III». Si el punto del modelo está a más de 35 km, aparece «Sin datos de mar: el punto más cercano con datos está a 41 km».
  - La probabilidad de lluvia sale «No disponible para esta hora» cuando la fuente es MET Norway.

## 4. Versión de un solo archivo (`dist/MARCHECK.html`)

Ya no consulta a ningún proveedor: pide todo al **servidor de MARCHECK** publicado (por defecto `https://marcheck.onrender.com`; se cambia con `python3 standalone/build.py https://tu-web`).

Probada contra el servidor de pruebas: 12 tarjetas destacadas, fichas con datos, 0 errores. Hosts usados: solo el servidor de MARCHECK (y las tipografías).

## 5. Despliegue: Dockerfile y Render

- **El `Dockerfile` de la 2.0 estaba vacío (0 bytes)** por un error mío al editarlo. Está reescrito: Python 3.13 + Copernicus Marine Toolbox con versiones fijadas, Node.js 22, usuario sin privilegios y control de salud. Hay un `.dockerignore` nuevo.
- **No he podido ejecutar `docker build`**: Docker funciona en este entorno, pero el acceso a Docker Hub (las imágenes base `python:3.13-slim` y `node:22-bookworm-slim`) está bloqueado. Por eso he **reproducido cada paso** de la construcción:
  1. Entorno Python limpio + `pip install -r server/copernicus/requirements.txt` desde PyPI: correcto. Muestra «Copernicus Marine Toolbox 2.5.3».
  2. Mismos archivos que copian las líneas `COPY` (todos existen).
  3. Arranque como en Render: `NODE_ENV=production`, usuario sin privilegios, `node --max-old-space-size=256 server/index.js`.
     - `/healthz` responde `{"ok":true}`.
     - El registro muestra las cadenas de proveedores.
     - El lector **real** de Copernicus se ejecuta. Sin red hacia Copernicus, informa de «no se puede conectar con el sistema de acceso de Copernicus Marine»: el error se clasifica y el servidor sigue funcionando.
- `render.yaml` usa `runtime: docker` con `dockerfilePath: ./Dockerfile` y pide las claves gratuitas (Copernicus, AEMET y el correo de contacto).

## 6. Cómo repetir las pruebas

```bash
pip install -r server/copernicus/requirements.txt     # una vez
npm test                                              # 62 pruebas
node test/load/loadtest.mjs 10000 500 ok              # ok | copernicus-caido | metno-429 | todo-caido
CPU_SHARE=0.5 node test/load/loadtest.mjs 2000 100
```

# MARCHECK — v1.9 (lista para publicar)

> **Para publicarla gratis en Internet, sigue `PUBLICAR.md`.** El informe de la revisión previa a la publicación está en `AUDITORIA.md`.

Una sola aplicación web, gratuita y sin registro, con cuatro modalidades: **PLAYA, SURF, PESCA y BUCEO**. Su pantalla principal es un buscador de playas, calas, puertos y localidades costeras de toda España (península, Baleares, Canarias, Ceuta y Melilla). Tiene un servidor que actualiza los datos automáticamente. **No usa ningún mapa** (ni Leaflet ni teselas).

## Estado real de cada función

Leyenda: ✅ funciona y está probado · ⚠️ programado, pero **sin probar contra la fuente real** · ❌ pendiente

| Función | Estado | Detalle |
|---|---|---|
| Pantalla «¿Qué quieres consultar hoy?» con las 4 modalidades | ✅ | Probado en móvil y escritorio |
| Pantalla principal con buscador central y lugares destacados en tarjetas con el color de la valoración | ✅ | Sin mapa. Probado en móvil y escritorio |
| Buscador: sugerencias al escribir, nombres alternativos, municipio y provincia en cada resultado | ✅ | Probado en móvil y escritorio. Tolera tildes, nombres parciales («macar»), una errata («malageta») y búsquedas con municipio («playa gijón») |
| Filtros por comunidad autónoma, provincia e isla | ✅ | |
| PESCA · «Información importante antes de salir a pescar», desde costa o desde embarcación | ✅ | Predicción costera y de alta mar de AEMET según la zona, avisos, viento, rachas, oleaje, corrientes y mareas, y enlaces oficiales de normativa por comunidad (`public/fishing.js`). No resume normativa: enlaza a la fuente oficial. Ceuta: no se encontró una página específica, se enlaza su web oficial |
| Búsqueda por localidad o zona costera («Punta Jandía»), municipio, provincia o isla | ✅ | Muestra las playas registradas a menos de 12 km con su estado |
| Búsqueda en vivo en OpenStreetMap (Photon) para lo que no esté en el catálogo | ⚠️ | Probada con respuestas simuladas en el formato de Photon; falta confirmarla contra el servicio real |
| «¿No encuentras tu playa?»: búsqueda por municipio o por coordenadas (decimales o grados, minutos y segundos) | ✅ | Si no hay datos, lo dice; nunca crea una ficha de una playa que no está en las fuentes |
| **Catálogo de 5.030 lugares** con estado de fiabilidad (1.540 verificados, 3.463 de una sola fuente y 27 por comprobar) | ⚠️ | Datos reales, pero **cobertura incompleta**: ver `COBERTURA.txt` y «Cobertura actual y huecos conocidos» |
| Procedencia de los datos en cada ficha (medición / previsión / punto cercano y su distancia) | ✅ | |
| Playas de interior (río, embalse): no se muestran datos de mar de un punto a más de 15 km | ✅ | |
| Fichas con datos ordenados según la modalidad | ✅ | Números grandes, una palabra clave y una explicación breve |
| Valoraciones orientativas por actividad | ✅ | Con pruebas automáticas. Nunca garantizan la seguridad |
| Avisos oficiales por encima de cualquier valoración | ✅ | Probado con avisos simulados |
| Actualización programada, caché en disco y límite de peticiones | ✅ | Probado en modo demostración |
| Detección de fallos de fuente, dato antiguo con su antigüedad y «Datos temporalmente no disponibles» | ✅ | Probado sin conexión a las fuentes |
| **Descarga real de Open-Meteo (oleaje, tiempo, mareas, corrientes y temperatura del agua)** | ⚠️ | El entorno donde se desarrolló no tenía acceso a internet. Hay que confirmarla en el primer despliegue (ver «Primera comprobación») |
| **Avisos reales de AEMET (RSS de Meteoalerta)** | ⚠️ | El formato de los títulos se ha deducido de la documentación de AEMET. Hay que confirmarlo en el primer despliegue |
| Asociación de avisos a cada playa | ⚠️ | Se hace por palabras clave de provincia, isla o litoral. Es aproximada: lo correcto es cruzar los polígonos CAP (ver hoja de ruta) |
| Coordenadas del catálogo | ✅ | Tomadas del IGN, de OSM o de AEMET (en ese orden). Las previsiones de los lugares destacados se piden en un punto en el agua (`qLat`/`qLon`); las del resto, en la coordenada de cada lugar, con la distancia al punto de malla indicada en la ficha |
| Mediciones reales (boyas) | ❌ | Esta versión **solo muestra previsiones de modelo** y lo indica en cada ficha |
| Visibilidad submarina | ❌ | No hay una fuente abierta fiable. La ficha dice «Sin datos fiables» |
| Probabilidad de lluvia | ⚠️ | Se muestra cuando Open-Meteo la ofrece para esa hora |

## Qué necesitas hacer tú

1. **Un servidor que esté siempre encendido**, con Node.js 20 o superior. No sirve un alojamiento «serverless», porque la actualización programada vive dentro del proceso. Opciones sencillas: un VPS (Hetzner, OVH, DigitalOcean…), Render, Railway o Fly.io (con Docker, ver abajo). Con 512 MB de RAM basta.
2. **Disco persistente** para la carpeta `data/`, donde se guarda la caché (`cache.json`). Si se pierde, simplemente se vuelve a descargar.
3. **Un dominio con HTTPS** (opcional, pero recomendado). Lo da el propio proveedor o un proxy como Caddy o Nginx.
4. **Open-Meteo:**
   - Sin clave, el uso gratuito es **solo para fines no comerciales**, con un límite de unas 10.000 llamadas al día. Con la configuración por defecto, MARCHECK usa unas 2.700 llamadas al día para el catálogo y como máximo unas 5.000 para las demás playas y zonas consultadas.
   - **Si MARCHECK lleva publicidad, tiene una empresa detrás o la usa una empresa de actividades, necesitas el plan comercial de Open-Meteo** (open-meteo.com/en/pricing). Pon la clave en `OPEN_METEO_API_KEY`: el servidor cambia solo a los servidores de pago.
5. **AEMET:** no hace falta ninguna clave, porque se usa el canal RSS público de avisos.
6. **Sin mapa:** la aplicación no usa ningún proveedor de mapas ni teselas.
7. **Correo de contacto:** pon `CONTACT_EMAIL`. Va en la cabecera User-Agent para que los proveedores puedan avisarte si hay algún problema.
8. **Textos legales:** antes de abrir al público, prepara un aviso legal y una política de privacidad. La app no usa cookies ni pide registro; solo guarda en el navegador la última modalidad elegida.

## Móvil y aplicación instalable (PWA)

**Diseño móvil (≤ 819 px):** barra inferior con las cuatro modalidades al alcance del pulgar; buscador grande (58 px de alto, letra de 18 px para que el iPhone no amplíe la pantalla); ficha a pantalla completa con el botón «Cerrar» abajo a la derecha; el botón «atrás» del teléfono cierra la ficha; todos los elementos táctiles miden al menos 44 × 44 px; márgenes para la muesca y la barra de gestos (`safe-area-inset`). En horizontal, las cinco cifras principales se ven en una fila. Tablets en vertical: contenido centrado; en horizontal y ordenador: ficha lateral como antes.

**Comprobado automáticamente** (`test/ui/audit2.py`) en iPhone SE, iPhone 15, iPhone 15 Pro Max, Galaxy S8, Pixel 7, un Android de 320 px, iPad mini y Galaxy Tab, en vertical y horizontal, y en ordenador: sin desplazamiento horizontal, sin botones de menos de 44 px, sin texto de menos de 12 px, resumen del mar visible al abrir la ficha, apartados desplegables, barra inferior y botón «atrás».

**Carga rápida:** primera visita ≈ 48 KB comprimidos (gzip). Las tipografías se cargan sin bloquear. Medido (`test/ui/slow_test.py`): con 3G lenta (400 kbit/s, 400 ms) el buscador aparece en ≈ 0,5 s y los lugares destacados en ≈ 2,6 s.

**PWA:** `public/manifest.webmanifest` (nombre, iconos 192/512 y «maskable», accesos directos a las cuatro modalidades), `public/sw.js` (la aplicación funciona sin conexión; los datos se piden siempre a la red primero y, sin conexión, se muestra la última copia guardada **marcada como tal** y con su antigüedad), iconos en `public/icons/` (regenerables con `scripts/make_icons.py`). En Android/Chrome aparece el botón «Instalar app»; en iPhone, un aviso indica «Compartir → Añadir a pantalla de inicio».

**Para que se pueda instalar** hay que publicar el servidor con **HTTPS** (o probar en `http://localhost`). El archivo único `dist/MARCHECK.html` se adapta igual al móvil, pero no puede instalarse como aplicación porque se abre como archivo local.

## Catálogo de playas

El catálogo (`data/beaches.json` + `data/catalog.json`) une **IGN, AEMET y OpenStreetMap**, con municipio, provincia, comunidad e isla calculados con los límites del IGN y las tablas del INE. Además, `data/localities.json` guarda **4.966 localidades costeras del INE** para buscar por zona (por ejemplo, «Punta Jandía» muestra las playas registradas alrededor). Si algo no está en el catálogo, la búsqueda en vivo de OpenStreetMap (Photon) puede encontrarlo y lo marca «por comprobar».

**No afirmamos que estén todas las playas de España.** El informe completo, con totales por comunidad, provincia, isla y estado, duplicados eliminados, huecos conocidos y 62 búsquedas de prueba de todas las comunidades, está en **`COBERTURA.txt`**.

| Fuente | Qué aporta | Licencia | Archivo |
|---|---|---|---|
| **IGN, Nomenclátor Geográfico Básico de España** (fenómeno «Playa», API `api-features.ign.es`) | 2.502 playas con nombre oficial (varios idiomas) y coordenadas | CC BY 4.0 | `data/sources/ign_ngbe/*.csv` |
| **AEMET**, listado oficial de playas con predicción | 591 playas con municipio oficial | Uso libre citando a AEMET | `data/sources/aemet_playas.csv` |
| **OpenStreetMap** (`natural=beach` con nombre; extracto público en GitHub) | 3.454 lugares, muchas calas pequeñas | ODbL | `data/sources/osm_enriched.json` |
| **IGN**, límites municipales (es-atlas) | Municipio de cada coordenada y validación | CC BY 4.0 | — |
| **INE**, municipios, islas y entidades de población | Provincia, comunidad, isla, municipio costero, localidades | Uso libre citando al INE | — |
| Nombres alternativos documentados | p. ej. «Las Catedrales», «Aguas Santas» | — | `data/sources/alias_documentados.csv` |

**Estados de fiabilidad**
- **Verificada**: coinciden dos fuentes independientes (IGN+OSM, IGN+AEMET, AEMET+OSM) o es una playa del listado oficial de AEMET cuya coordenada cae en su municipio.
- **Una sola fuente**: aparece solo en el IGN o solo en OSM, sin contradicciones.
- **Por comprobar**: datos oficiales incoherentes (p. ej. coordenada de AEMET a 13 km de su municipio), nombres dudosos o lugares destacados sin respaldo en ninguna fuente.

**Cómo se eliminan duplicados** (`scripts/merge_sources.py`): se agrupan los registros de las tres fuentes con el mismo nombre «núcleo» (sin «playa / praia / platja / hondartza», artículos…) a ≤ 1 km (≤ 2 km con el nombre idéntico, ≤ 2,5 km si una es de AEMET). Un mismo identificador del IGN con dos nombres oficiales («Playa de Ea» / «Eako hondartza») es un solo lugar con nombre alternativo. Los nombres compuestos de AEMET («Butihondo y El Matorral») no absorben playas distintas. Coordenadas: primero IGN, luego OSM, luego AEMET.

**Para regenerarlo:**
```bash
python3 -I scripts/merge_sources.py   --topo …/es-atlas/es/municipalities.json --ine-dir …/datos-referencia/direcciones
python3 -I scripts/build_localities.py --topo …/es-atlas/es/municipalities.json --ine-dir …/datos-referencia/direcciones
python3 -I scripts/coverage_report.py . > COBERTURA.txt
python3 standalone/build.py
```
`data/sources/featured_base.json` guarda los lugares destacados originales; `merge_sources.py` escribe `data/catalog.json` a partir de él.

**Para completarlo** hace falta acceso a internet desde donde se ejecute: `npm run catalog` descarga OSM completo (Overpass) y el IGN puede descargarse entero desde `https://api-features.ign.es/collections/namedplace/items?tipo=Playa`. Los catálogos autonómicos y el inventario del Ministerio (MITECO) aún no se han integrado.

## Procedencia de los datos en cada ficha

Cada ficha distingue tres cosas:

- **Mediciones en ese lugar:** en esta versión no hay (ni boyas ni estaciones). La ficha lo dice.
- **Previsión del mar:** se busca en la celda del modelo de oleaje que contiene la playa. Si esa celda es tierra, se buscan las celdas vecinas, a unos 10 y 20 km, y se usa la más cercana con datos. La ficha muestra siempre la distancia. Si el punto con datos está a más de 15 km, no se usa.
- **Previsión del tiempo:** punto de malla del modelo meteorológico, también con su distancia.

Nunca se presenta una previsión como exacta para la playa: siempre se dice que es la previsión de una zona o de un punto cercano.

## Arranque

```bash
npm start                      # producción (datos reales)
npm run demo                   # datos ficticios, con un aviso naranja visible; solo para probar
npm test                       # pruebas de la lógica
```

Con Docker:

```bash
docker build -t marcheck .
docker run -d -p 8080:8080 -v marcheck-data:/app/data -e CONTACT_EMAIL=tu@correo.es marcheck
```

### Primera comprobación (imprescindible)

1. Arranca con `npm start` y espera un minuto.
2. Abre `https://tu-dominio/api/status`. En `marine`, `weather` y `warnings` debe aparecer `lastOk` con una fecha y `lastError: null`.
3. En los registros del servidor debe aparecer, por ejemplo, `marine: 85/85 ubicaciones con datos`. Si alguna ubicación sale sin datos de mar, su coordenada está en tierra para el modelo: muévela un poco mar adentro en `data/catalog.json`.
4. En `warnings`, el `count` debe coincidir más o menos con los avisos que publica aemet.es. Si no aparece ninguno cuando sí los hay, el formato del título ha cambiado: revisa `parseRss` en `server/sources/aemet.js`.

## Variables de entorno

| Variable | Por defecto | Para qué sirve |
|---|---|---|
| `PORT` | 8080 | Puerto HTTP |
| `DATA_DIR` | `./data` | Carpeta del catálogo y de la caché |
| `OPEN_METEO_API_KEY` | — | Clave del plan comercial de Open-Meteo |
| `CONTACT_EMAIL` | — | Correo de contacto en el User-Agent |
| `MARINE_REFRESH_MIN` | 180 | Cada cuántos minutos se actualiza el mar (los modelos de oleaje cambian pocas veces al día) |
| `WEATHER_REFRESH_MIN` | 60 | Cada cuántos minutos se actualiza el tiempo |
| `WARNINGS_REFRESH_MIN` | 15 | Cada cuántos minutos se revisan los avisos de AEMET |
| `POINT_TTL_MIN` | 60 | Cuánto tiempo se guarda en caché la previsión de una zona (playas no destacadas, coordenadas, municipios) |
| `POINT_DAILY_BUDGET` | 2500 | Zonas nuevas consultadas al día (playas no destacadas, coordenadas, municipios). Al agotarse, se usa el lugar del catálogo más cercano y se indica |
| `NODE_ENV` | — | `production` en la web pública |
| `SITE_URL` | dominio de la visita | Dirección pública sin barra final (robots.txt, sitemap.xml, etiquetas para Google) |
| `GOOGLE_SITE_VERIFICATION` | — | Código de verificación de Google Search Console (etiqueta HTML) |
| `TRUST_PROXY_HOPS` | 1 en producción | Número de proxies delante del servidor, para conocer la IP real en el límite de consultas |
| `OPEN_METEO_MARINE_URL` / `OPEN_METEO_FORECAST_URL` | API pública | Solo para una instancia propia de Open-Meteo o para las pruebas |
| `MARCHECK_DEMO` | — | `1` = datos ficticios (solo pruebas locales). **Bloqueado con `NODE_ENV=production`** |

## Cómo funciona la actualización automática

- **El visitante nunca provoca una petición a la fuente al abrir una playa.** El catálogo se descarga por lotes (50 ubicaciones por petición) según el calendario de arriba y se guarda en disco.
- Las **playas no destacadas** y las consultas por coordenadas se agrupan en celdas de 0,1° (unos 11 km). Si dos personas consultan lugares cercanos, la segunda recibe la copia en caché. Además, hay un límite de 20 consultas por minuto y por IP, y un presupuesto diario.
- **Si una fuente falla**, se reintenta cada 10 minutos. Mientras tanto, la ficha muestra el último dato con su antigüedad («obtenida hace 4 h») o, si no hay ninguno, «Datos temporalmente no disponibles».
- Los datos se marcan como **desactualizados** a partir de 3 h (tiempo), 9 h (mar) o 2 h (avisos).
- `GET /api/status` muestra el estado de cada fuente, el consumo del día y los errores. Sirve para un monitor externo (por ejemplo, UptimeRobot comprobando que `lastOk` sea reciente).
- **Previsión y medición:** todos los datos son previsiones de modelo. Cada ficha lo dice («Previsión de modelo, no es una medición») y nunca se presentan como medidas.

## Estructura

```
server/index.js            Servidor HTTP y API (/api/places, /api/beach/:id, /api/search, /api/filters, /api/nearby, /api/point, /api/status)
scripts/build-catalog.mjs  Importador del catálogo de OpenStreetMap
public/search.js           Motor de búsqueda (sugerencias, nombres alternativos, erratas, filtros, coordenadas)
standalone/                Versión de un solo archivo (api-local.js y build.py)
server/service.js          Caché, calendario de actualización, previsión por zonas, frescura de datos
server/sources/openmeteo.js  Open-Meteo Marine + Forecast (por lotes, con reintentos)
server/sources/aemet.js    Avisos AEMET (RSS Meteoalerta)
server/demo.js             Datos ficticios para el modo demostración
public/                    Aplicación web (HTML, CSS y JS sin compilación, sin librerías externas)
public/assess.js           Etiquetas («FUERTE VIENTO», «MAR TRANQUILO»…) y valoraciones por modalidad
data/catalog.json          Catálogo editable de lugares
test/                      Pruebas
```

`data/catalog.json` contiene los **lugares destacados**: se actualizan de forma programada y aparecen como tarjetas de color en la pantalla principal. Las demás playas del catálogo se encuentran con el buscador, y sus datos se piden al abrirlas y se guardan en caché por zonas de unos 11 km. Para **añadir un lugar destacado**, añade una entrada a `data/catalog.json` y reinicia el servidor. Campos: `id`, `name`, `place`, `region`, `zone`, `type` (playa, cala, puerto o buceo), `lat` y `lon` (en el agua), `facing` (grados hacia los que mira la playa, opcional: sirve para saber si el viento es terral en surf), `tz` y `warnKeys` (palabras de la provincia o del litoral para asociar avisos).

## Hoja de ruta (aún no está hecho)

1. **Mediciones reales** con las boyas y mareógrafos de Puertos del Estado (portus.puertos.es). Hay que confirmar con ellos las condiciones de acceso y uso de los datos.
2. **Mareas oficiales** con las predicciones de Puertos del Estado o del IHM, en lugar del nivel del mar del modelo.
3. **Avisos por polígono:** descargar los mensajes CAP completos y cruzar el polígono de cada aviso con la ubicación de la playa.
4. **Predicción marítima costera de AEMET** (texto oficial por zona), con clave gratuita de AEMET OpenData.
5. Contrastar el catálogo de OpenStreetMap con los catálogos oficiales autonómicos (PATIVEL, Baleares, Bizkaia, Galicia) y con la Guía de Playas del Ministerio si vuelve a publicarse.
6. Instalación como app (PWA) e idiomas inglés, catalán, gallego y euskera.

---
Datos meteorológicos: Open-Meteo.com (CC BY 4.0). Avisos: AEMET. Playas: © colaboradores de OpenStreetMap (ODbL). Municipios: IGN (CC BY 4.0) e INE.
MARCHECK es una herramienta orientativa: no garantiza la seguridad de ninguna actividad en el mar.

# Cómo actualizar MARCHECK sin perder funcionalidades

## 1. Pasar a la versión 2.1 (sin Open-Meteo)

1. **Consigue las claves gratuitas** (ver `PROVEEDORES.md`, apartado 6):
   - **Copernicus Marine:** regístrate en https://marine.copernicus.eu (*Register*) y confirma el correo. Tu usuario y contraseña son `COPERNICUS_USERNAME` y `COPERNICUS_PASSWORD`.
   - **AEMET OpenData:** pide la clave en https://opendata.aemet.es; llega por correo.
2. En **Render → tu servicio → Environment**:
   - **Añade** `CONTACT_EMAIL`, `COPERNICUS_USERNAME`, `COPERNICUS_PASSWORD` y `AEMET_API_KEY`.
   - **Borra**, si existen, `OPEN_METEO_API_KEY` y `OPEN_METEO_MONTHLY_CALLS`: ya no se usan. Si tenías contratado Open-Meteo, puedes darlo de baja.

   Guarda. **No pongas claves en archivos del repositorio.**
3. **Sustituye los archivos del repositorio** por los de este paquete y súbelos a GitHub. Desde la web: *Add file → Upload files*, arrastra todo y pulsa *Commit changes*.
   - **Archivos nuevos:** `server/copernicus/` (`extract.py` y `requirements.txt`), `server/data/providers/copernicus.js`, `server/data/providers/noaa.js`, `public/datacore.js` y `.dockerignore`.
   - **Archivos que hay que BORRAR en GitHub** (abre cada archivo → papelera → *Commit changes*). Si se quedan, no se usan, pero confunden:
     - `server/data/providers/openmeteo.js`
     - `public/openmeteo.js`
     - `server/sources/openmeteo.js` (si sigue de la 1.9)
     - `public/direct.js` (si sigue de la 1.9)
     - `standalone/api-local.js`
   - **Comprueba que `Dockerfile` no esté vacío** (en la 2.0 lo estaba). Ábrelo en GitHub: debe empezar por `# MARCHECK — imagen para publicar` y tener unas 40 líneas.
4. Render vuelve a construir solo (`autoDeploy`).
   - La primera vez tarda **unos 5–10 minutos**, porque instala Python y la herramienta de Copernicus.
   - En **Events → Deploy logs** debe aparecer `Copernicus Marine Toolbox 2.5.3` y, al final, **Live**.

## 2. Primera comprobación (10 minutos)

1. **En Render → Logs**, al arrancar, debe aparecer:
   ```
   Proveedores de tiempo: metno → aemet. Proveedores de mar: copernicus → copernicus-global → noaa.
   ```
   No debe aparecer ningún `AVISO: falta …`.
2. **Espera unos 5 minutos y abre `https://TU-WEB/api/status`:**
   - `data.providers.copernicus.stats.ok` debe ser mayor que 0, y `breaker.state` debe ser `"closed"`.
   - `data.cache.marine.withData` y `data.cache.weather.withData` deben acercarse a **614**.
3. **Abre la web**, busca «Cofete» y despliega «Fuentes y precisión de los datos». Debe decir:
   - «Mar: Copernicus Marine (modelo IBI)»
   - «Tiempo: MET Norway»
4. **Prueba los cuatro modos.** Comprueba que aparecen la temperatura del agua, las corrientes (buceo) y las mareas (pesca).

**Si `copernicus` sale `"open"`**, mira `breaker.lastError`:
- `usuario o contraseña … no válidos`: revisa `COPERNICUS_USERNAME` y `COPERNICUS_PASSWORD`. Usa el **usuario**, no el correo, y confirma antes el registro por correo.
- Contiene `cmems_mod_ibi_…` y `not found`: Copernicus ha renombrado el conjunto de datos. Busca el nombre nuevo en la página del producto `IBI_ANALYSISFORECAST_WAV_005_005` (o `…_PHY_005_001`) y ponlo en `CMEMS_IBI_WAV` (o `CMEMS_IBI_PHY`), sin tocar el código.
- `no se puede ejecutar Python`: la imagen no se ha construido con el `Dockerfile`. Comprueba que `render.yaml` dice `runtime: docker`.

Mientras Copernicus no responda, el oleaje llega de NOAA. La ficha lo indica, y la temperatura del agua, las corrientes y las mareas salen «Sin datos».

## 3. Revisar los registros de Render

Yo no tengo acceso a tu cuenta de Render, así que esta comprobación tienes que hacerla tú.

**Render → tu servicio → Logs.** Al arrancar deben aparecer estas líneas:

```
Catálogo: 5025 lugares (85 destacados).
Proveedores de tiempo: metno → aemet. Proveedores de mar: copernicus → copernicus-global → noaa.
Malla costera: 614 ubicaciones fijas (85 destacadas + zonas del catálogo de 5025 lugares).
MARCHECK escuchando en http://localhost:8080
avisos: N avisos activos en España.
```

Qué buscar (usa el buscador de la pestaña Logs):

| Texto | Qué significa | Qué hacer |
|---|---|---|
| `AVISO: faltan COPERNICUS_USERNAME y COPERNICUS_PASSWORD` | El oleaje llega solo de NOAA y no hay agua, corrientes ni mareas | Añadir la cuenta gratuita de Copernicus |
| `AVISO: falta AEMET_API_KEY` | No hay alternativa a MET Norway para el tiempo | Añadir la clave gratuita |
| `AVISO: falta CONTACT_EMAIL` | MET Norway puede bloquear las peticiones | Añadir `CONTACT_EMAIL` |
| `Out of memory` (en Events) | El servidor se ha quedado sin memoria | Cambiar a Render Standard (ver `PROVEEDORES.md`) |
| `EN PAUSA hasta …` | Un proveedor ha fallado o ha pedido esperar. MARCHECK usa otro. | Nada, si al rato aparece `de nuevo disponible`. Si se repite durante horas, revisa `/api/status`. |
| `ERROR: no hay ningún proveedor de datos marinos activo` | Falta toda fuente de oleaje | Revisar las claves |
| `ERROR avisos:` | El RSS de AEMET no responde | Se reintenta solo cada 10 min |

Con la versión anterior, cada fallo escribía una línea `ERROR weather: … (429)`. Ahora un proveedor que falla escribe **una** línea al entrar en pausa y otra al volver.

Para recibir un aviso por correo si la web cae, crea un monitor gratuito (por ejemplo, UptimeRobot) que compruebe `https://TU-WEB/healthz` cada 5 minutos.

## 4. Comprobar la carga en tu propia web (opcional)

En tu ordenador, con Node.js 20 o superior y una copia del repositorio:

```bash
TARGET=https://TU-WEB node test/load/loadtest.mjs 300 30
```

Todas las peticiones salen de tu IP, así que a partir de 60 por minuto el límite por usuario responderá 429. Esa es la protección contra abusos funcionando.

Para medir solo la capacidad:
1. Sube antes en Render `REQUESTS_PER_IP_PER_MIN` (por ejemplo, a `100000`).
2. Haz la prueba.
3. **Vuelve a dejarlo en 60.**

Durante la prueba, mira en Render la pestaña **Metrics** (CPU y memoria).

## 5. Reglas para futuras actualizaciones (para no perder nada)

1. **Pasa las pruebas antes de subir nada:** `npm test` debe pasar entero (necesita Node.js 20+ y Python 3 con `pip install -r server/copernicus/requirements.txt`). Para la interfaz:
   ```bash
   npm run demo
   python3 test/ui/modes_devices.py http://localhost:8080/
   ```
   La interfaz también se puede probar contra el simulador: ver la cabecera de `test/upstream.test.js`.
2. **Nunca hagas que el navegador llame a un proveedor.** Toda consulta nueva va en `server/data/providers/` y pasa por la pasarela (`server/data/gateway.js`). La prueba «el navegador no puede llamar a los proveedores» lo vigila.
3. **Para añadir un proveedor:**
   - Crea `server/data/providers/nuevo.js` con la misma forma que los demás: `id`, `kinds`, `batchMax`, `budget`, `rate`, `supports`, `cost` y `fetch`, y que devuelva `{ gridLat, gridLon, series[{ t, … }], hasData }`. Los campos que no tenga van a `null`, nunca a un valor supuesto.
   - Regístralo en `server/data/setup.js` y añade su formato al simulador y una prueba.
4. **Catálogo:** `data/catalog.json` (85 destacados), `data/beaches.json` (resto) y `data/localities.json` (localidades). No los reduzcas. Las pruebas `catalog.test.js` comprueban casos concretos (Cofete, Punta Jandía, La Turbia…). Si los regeneras con `npm run catalog`, la malla costera se recalcula sola al arrancar.
5. **Antigüedad de los datos:** no subas `MAX_MARINE_AGE_H` ni `MAX_WEATHER_AGE_H` para «tapar» un fallo. Son el tope a partir del cual una previsión vieja deja de mostrarse.
6. **Modo demostración** (`MARCHECK_DEMO=1`): solo en tu ordenador. El servidor se niega a arrancar si se combina con `NODE_ENV=production`.
7. **Versión de un solo archivo:** `python3 standalone/build.py https://TU-WEB` regenera `dist/MARCHECK.html`. Ese archivo pide los datos a tu web publicada (nunca a los proveedores).
8. **Service worker:** cambia `VERSION` en `public/sw.js` cada vez que publiques cambios de la interfaz, para que los móviles descarguen la versión nueva.

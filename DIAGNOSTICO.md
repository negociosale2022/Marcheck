# MARCHECK v2.2: informe de la auditoría técnica (18-12-2026)

## 1. Qué veías

- La web mostraba «Datos temporalmente no disponibles: no hay conexión con el servidor de MARCHECK».
- Render había reiniciado la instancia.
- Los registros sí eran correctos: los proveedores se mostraban bien y el servidor escuchaba en el puerto 10000.

## 2. Qué comprobé en tu web real (navegador en la nube, 17-12-2026 ≈ 21:00)

| Hora | `https://marcheck.onrender.com/api/status` |
|---|---|
| t = 0 | **502 Bad Gateway** (página HTML de Render: «This service is currently unavailable») |
| t + 20 s | Responde. Recién arrancado: MET Norway con datos reales (192 ubicaciones); **Copernicus leyendo su primer lote (150 puntos), 0 terminados** |
| t + 50 s | Sigue igual: Copernicus aún sin terminar |
| t + 75 s | **502 otra vez**: la instancia se ha caído en mitad de la lectura de Copernicus |

Se repite en bucle. Como el disco de Render es efímero, cada reinicio empieza sin caché, vuelve a lanzar la misma lectura de Copernicus y vuelve a caer.

## 3. Causa raíz

**El lector de Copernicus agotaba la memoria del contenedor (512 MB) y Render reiniciaba la instancia entera.**

1. La herramienta oficial de Copernicus (`copernicusmarine.open_dataset`) agrupa por defecto **hasta 100 trozos** del almacén Zarr en cada bloque de lectura (`chunk_size_limit = -1`). Lo comprobé en su código.
2. En los datos reales de IBI (ficha STAC consultada el 17-12-2026), un trozo del servicio «por series» ocupa 3.264 horas × 16 × 16 celdas. Mi lector de la v2.1 pedía 150–200 puntos de toda la costa con una selección vectorizada, de modo que cada bloque agrupado traía cientos de MB por variable.
3. Junto a Node.js (~120–270 MB) y las librerías de Python (~185 MB), eso supera los 512 MB. Render mata el contenedor, y no solo el proceso de Python, porque cuenta la memoria de todo el contenedor.
4. **Reproducido aquí** con datos sintéticos troceados como los reales: el patrón de lectura antiguo llega a 327 MB **solo en el lector**, con un dominio 3 veces menor y trozos 22 veces más cortos en el tiempo que los reales. Con los datos reales es muy superior.

**Por qué el navegador decía «no hay conexión»:** mientras la instancia se reinicia, Render responde con su página HTML de error 502.

- El navegador intentaba leerla como JSON, fallaba y caía en el mensaje genérico de «no hay conexión».
- El service worker también devolvía esa página 502 tal cual.
- La portada decía «No hay lugares destacados en esta zona» cuando en realidad no se había podido cargar nada.

## 4. Revisión punto por punto

| Punto | Resultado |
|---|---|
| 1. Rutas del navegador = rutas del servidor | ✔ Las 6 rutas que usa el navegador (`/api/places`, `/api/search`, `/api/filters`, `/api/nearby`, `/api/beach/:id`, `/api/point`) existen en el servidor. Rutas relativas (mismo dominio). Probadas una a una: 200/400/404 con JSON válido; 405 para POST. **No era la causa.** |
| 2. CORS, HTTPS y rutas relativas | ✔ Mismo origen, HTTPS de Render y `Access-Control-Allow-Origin: *` en la API de solo lectura. **No era la causa.** |
| 3. ¿Llegan las peticiones a Render? | ✔ Llegan. El problema es que la instancia **se estaba reiniciando** (502 de Render). |
| 4. ¿Datos reales de Copernicus y AEMET? | **MET Norway:** datos reales confirmados en tu web. **NOAA:** consulta real hecha con el mismo formato del servidor (oleaje de 4,6–5,2 m frente a A Coruña; tierra = vacío). **Copernicus:** nombres de conjuntos y variables comprobados en el catálogo oficial (STAC); la lectura real no podía terminar por el fallo de memoria. **AEMET:** no se había usado (solo es alternativa). Para comprobar ambos con tus claves, abre **`/api/diagnostico`** (nuevo) tras desplegar. |
| 5. Un proveedor no bloquea a los demás | ✔ Cada uno tiene su circuit breaker y su cola. El lector de Copernicus es un proceso aparte. **Pero** al agotar la memoria arrastraba a todo el contenedor. Corregido: ahora hay memoria acotada y un vigilante que corta solo ese proceso. |
| 6. El navegador interpreta respuestas y errores | ✘ → ✔ No sabía interpretar respuestas que no fueran JSON (el 502 de Render). Corregido (ver abajo). |
| 7. Reinicios por errores, memoria o excepciones | ✘ → ✔ Memoria: **la causa**, corregida. Excepciones: añadidos manejadores globales que registran el error sin tumbar el servidor. |

## 5. Correcciones

**Servidor**

1. **Lector de Copernicus con memoria acotada** (`server/copernicus/extract.py`):
   - Se abre sin agrupar trozos (`chunk_size_limit=0`): solo se descarga y decodifica lo que se lee.
   - **Malla costera (614 puntos):** se lee «por mapas», un instante y una variable cada vez, y de cada mapa se toman los 614 puntos. Es UNA lectura para toda la malla.
   - **Zona nueva (≤ 12 puntos):** se lee «por series», con una ventana pequeña alrededor del punto.
   - Ventana temporal: desde la medianoche de hoy (para las mareas del día) hasta +50 h.
2. **Vigilante de memoria** (`server/data/providers/copernicus.js`):
   - Si el lector pasa de `COPERNICUS_MAX_MB` (330 MB), se corta **solo** ese proceso. El error queda registrado, el servidor sigue y se usa la alternativa (NOAA).
3. **Lecturas de Copernicus:**
   - Toda la malla, en una sola lectura cada 6 h: el modelo IBI se publica 2 veces al día.
   - Sin búsquedas «en anillo» de más, porque el lector ya busca la celda de mar.
   - El modelo global solo se usa para usuarios que esperan.
4. **Registro de cada lectura de Copernicus:** puntos, segundos, lecturas y pico de memoria. Se ve en los logs y en `/api/status` → `copernicusRuns`, junto con la memoria y el tiempo en marcha del servidor.
5. **`/api/diagnostico`** (nuevo): pide un punto real (Cofete) a cada proveedor activo y muestra si respondió, cuánto tardó, el error y los valores de la hora actual.
   - Usa la misma cola que el resto, así que nunca hay dos lecturas de Copernicus a la vez.
   - Resultado reutilizado durante 10 minutos; no expone claves.
6. Manejadores de `unhandledRejection` y `uncaughtException` (se registran y el servidor sigue), y tiempos máximos por petición.

**Navegador**

7. Toda respuesta pasa por `getApi()`. Si no es JSON (502/503/504 de Render) o no hay red, se convierte en un aviso claro, por ejemplo «El servidor de MARCHECK no está disponible en este momento (HTTP 502: se está iniciando o reiniciando)», y **se reintenta solo**:
   - la portada, cada 20 s;
   - la ficha, a los 10 s y luego con esperas crecientes, mientras siga abierta.
8. La portada distingue «Cargando…», «No se han podido cargar… reintentando» y «No hay lugares en esta zona».
9. Service worker (versión 2.2.0): un 5xx no-JSON de Render se trata como fallo de red. Se sirve la copia guardada (marcada) o un aviso JSON que la aplicación entiende.

**No se ha tocado:** el diseño, las cuatro modalidades, el catálogo de 5.025 lugares ni ningún dato. Nunca se muestran datos inventados.

## 6. Pruebas realizadas

| Prueba | Resultado |
|---|---|
| `npm test` (65 pruebas, 3 nuevas de la causa raíz) | **65 de 65** |
| Lector de Copernicus, malla completa (614 puntos), datos sintéticos troceados como los reales | 614 de 614 con datos; 618 lecturas; **pico de 185–191 MB** (antes, 327 MB y creciendo con los datos reales) |
| Vigilante: límite artificial de 40 MB | Se corta solo el lector, el error se clasifica («memoria») y Node no se ve afectado |
| **Simulación de Render:** producción, arranque en frío + 5.000 usuarios simulados (28.000 peticiones), midiendo Node.js y Python juntos | **Pico total del contenedor: 381 MB** (< 512 MB); 0 errores; ningún reinicio |
| Navegador real con la API devolviendo la página 502 de Render y luego recuperándose | Explica el 502, reintenta solo y muestra los datos al volver (12 tarjetas y la ficha completa); 0 errores JS |
| Cuatro modos × iPhone, Android (vertical y horizontal) y escritorio | 20 de 20 con datos; 0 llamadas del navegador a proveedores; 0 errores JS |
| Rutas API (códigos, tipo de contenido, CORS, 404, 405) | Todas correctas |
| Diagnóstico de proveedores (con los simuladores) | MET Norway, AEMET, Copernicus IBI, Copernicus global y NOAA responden con los valores esperados |
| Consultas reales desde aquí | Catálogo STAC de Copernicus (conjuntos y variables correctos), NOAA ERDDAP (formato correcto, datos reales) y tu `/api/status` (MET Norway real) |

**Lo que no he podido hacer desde aquí:**
- Leer Copernicus con **tu** cuenta (no tengo tus credenciales).
- Consultar AEMET con **tu** clave.
- Entrar en el panel de Render.

`/api/diagnostico` está pensado justo para comprobarlo en cuanto despliegues (ver `ACTUALIZAR.md`, apartado 2).

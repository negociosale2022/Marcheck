# MARCHECK: proveedores de datos, límites y costes (versión 2.1, sin Open-Meteo)

*Condiciones consultadas en las webs oficiales de cada proveedor el 17 de diciembre de 2026. Pueden cambiar.*

**MARCHECK ya no usa Open-Meteo.** No hace ninguna consulta a su servicio y no necesita su plan de pago. **Todos los proveedores de datos son gratuitos.** El único de pago, Stormglass, es opcional y está desactivado si no pones su clave.

## 1. Proveedores elegidos y por qué

| Papel | Proveedor | Datos | Por qué |
|---|---|---|---|
| **Mar, principal** | **Copernicus Marine Service (UE)**, modelo **IBI** (Iberia-Vizcaya-Irlanda) | Altura, dirección y periodo del oleaje, mar de fondo, **temperatura del agua**, **corrientes** y **nivel del mar con marea** | Servicio oficial europeo y gratuito, con registro. Permite el uso comercial citando la fuente. Su modelo regional cubre **toda España** (26–56° N, 19° O–5° E: península, Baleares, Canarias, Ceuta y Melilla) con celdas de ~3 km y previsión horaria. Lo produce un consorcio con sede en Madrid (Nologin) y lo calcula el CESGA en Galicia. |
| Mar, alternativa 1 | **Copernicus Marine, modelo global** | Oleaje cada 3 h (~9 km), temperatura del agua y corrientes | Se usa si falla el modelo IBI. **Su nivel del mar no incluye la marea astronómica**, así que con él las mareas salen «Sin datos». |
| Mar, alternativa 2 | **NOAA WaveWatch III** (EE. UU.), vía ERDDAP | **Solo oleaje**: altura, periodo, dirección y mar de fondo | Gratuito, de dominio público y sin clave. Funciona con **otra infraestructura** (EE. UU.): sigue disponible aunque Copernicus entero esté caído. Tiene dos réplicas (PacIOOS y NOAA CoastWatch). Es un modelo grueso (0,5°, ~50 km): la ficha indica la distancia al punto del modelo y no se usa a más de 35 km. **Temperatura del agua, corrientes y mareas: «Sin datos».** |
| Mar, opcional (de pago) | Stormglass | Oleaje, agua y corrientes (sin mareas) | Solo si contratas un plan y pones `STORMGLASS_API_KEY`. |
| **Tiempo, principal** | **MET Norway** (Instituto Meteorológico de Noruega) | Viento, rachas (~60 h), dirección y temperatura del aire | Gratuito, institucional y con licencia CC BY 4.0 (permite el uso comercial). Sin cupo diario. **No da probabilidad de lluvia en España**: ese dato sale «Sin datos». |
| Tiempo, alternativa | **AEMET OpenData** | Temperatura, viento, racha y **probabilidad de lluvia** (oficial, por municipio) | Gratuito con clave. Su límite no está publicado, así que se usa solo para usuarios que esperan y cuando MET Norway falla. |
| Avisos oficiales | AEMET Meteoalerta (RSS) | Avisos costeros y meteorológicos | Sin clave. Sin cambios. |

**Descartados:**
- **Open-Meteo:** lo pediste tú; además, su plan gratuito limita por IP compartida en Render.
- **Puertos del Estado:** sus condiciones no permiten ceder los datos a terceros.
- **Oceanforecast de MET Norway:** no cubre España.

### Cómo se leen los datos de Copernicus

Copernicus no tiene una API sencilla «por punto». Se lee con su herramienta oficial, **Copernicus Marine Toolbox** (Python), que el `Dockerfile` instala.

El servidor lanza `server/copernicus/extract.py` como un proceso aparte, **uno cada vez**. Cada proceso pide hasta 200 ubicaciones de golpe y termina al acabar, así que su memoria se libera. Para cada lugar toma la **celda de mar más cercana** (a 12 km como máximo): una celda de tierra no tiene datos y no se usa.

### Cadenas automáticas

- **Mar:** Copernicus IBI → Copernicus global → (Stormglass, si lo contratas) → NOAA
- **Tiempo:** MET Norway → AEMET

### Windguru

No se usa. Sus condiciones de API (versión 2026-10) prohíben usar los datos en servicios cuyo contenido principal sean previsiones, y MARCHECK lo es. Detalle en `CAMBIOS-v2.3.md`.

## 2. Variables de cada modo y su origen

| Modo | Variable | Normal | Si cae la fuente principal |
|---|---|---|---|
| PLAYA, SURF, PESCA, BUCEO | Altura, dirección y periodo del oleaje | Copernicus IBI | Copernicus global → NOAA |
| SURF | Mar de fondo (altura, dirección, periodo) | Copernicus IBI | Copernicus global → NOAA |
| PLAYA, BUCEO | Temperatura del agua | Copernicus IBI | Copernicus global → **Sin datos** con NOAA |
| BUCEO | Corriente superficial | Copernicus IBI | Copernicus global → **Sin datos** con NOAA |
| PESCA, SURF | Mareas | Copernicus IBI (nivel del mar con marea) | **Sin datos** |
| Todos | Viento, rachas, dirección, temperatura | MET Norway | AEMET |
| PLAYA | Probabilidad de lluvia | **AEMET**, combinado hora a hora (MET Norway no la da en España) | «No disponible» |
| BUCEO | Visibilidad bajo el agua | **Sin datos** (ninguna fuente abierta fiable) | — |

## 3. Límites y cómo los respeta MARCHECK

| Proveedor | Límite oficial | Lo que configura MARCHECK |
|---|---|---|
| Copernicus Marine | Gratuito; no publica un cupo, pide un uso razonable | Un solo proceso a la vez; hasta 120 procesos por hora. Lo normal son unos 4 cada 3 horas para la malla costera, más las zonas nuevas. |
| NOAA (ERDDAP) | Servicio público; pide no saturarlo | 2 peticiones/s, 60/min y 4.000/día. Como máximo la mitad para la actualización programada. |
| MET Norway | < 20 peticiones/s; User-Agent con contacto; respetar `Expires` | 8 peticiones/s; no repite una zona antes de su `Expires`; `CONTACT_EMAIL` en el User-Agent |
| AEMET OpenData | No publicado (responde 429) | 30 peticiones/min, 1 a la vez, una sola consulta por municipio cada hora y nunca para la actualización programada |
| Stormglass (opcional) | 500 / 5.000 / 25.000 peticiones al día según el plan | 95 % del cupo; la mitad reservada para usuarios |

**En todos los proveedores:**
- **429:** pausa respetando `Retry-After`.
- **402:** pausa hasta la medianoche UTC.
- **5xx, tiempos de espera o claves rechazadas:** un reintento; tras 3 fallos, pausa creciente (de 1 a 30 minutos) y después **una** petición de prueba.

Todo es visible en `/api/status` → `data.providers`.

## 4. Volumen de consultas

- La **malla costera** cubre los 5.025 lugares del catálogo con **614 ubicaciones**.
- **Horario:** solo a las **00:00 y a las 12:00**. **Mar:** las 614 ubicaciones en **una sola lectura** de Copernicus por ronda, es decir, **2 lecturas al día**.
- **AEMET:** una consulta por municipio y ronda: 330 municipios × 2 peticiones × 2 rondas = **1.320 peticiones al día**.
- **Tiempo:** 614 consultas a MET Norway por ronda, es decir, **1.228 al día**.
- **Abrir una playa del catálogo, cambiar de modo o recargar no genera ninguna consulta a un proveedor.**
- **Zonas nuevas fuera del catálogo** (coordenadas o búsqueda en vivo): una consulta de mar y otra de tiempo cada una. Hay un máximo de 60 por usuario y 3.000 en total al día.
- **El volumen no crece con las visitas.** Por eso el coste de los datos es 0 tengas los usuarios que tengas.

## 5. Coste mensual

| Concepto | Coste |
|---|---|
| Datos (Copernicus, NOAA, MET Norway, AEMET) | **0 €** |
| Stormglass (opcional, no necesario) | 0 € si no lo contratas (desde 19 €/mes) |
| Servidor Render **Free** | 0 $; se duerme tras 15 minutos sin visitas y tarda ~1 minuto en despertar |
| Servidor Render **Starter** (recomendado) | **7 $/mes**; siempre despierto, 512 MB de RAM |
| Servidor Render Standard | 25 $/mes, 2 GB de RAM; solo si Starter se queda sin memoria (ver abajo) |

| Visitas al día | Datos | Servidor recomendado | Total |
|---|---|---|---|
| 100 | 0 € | Starter 7 $ (o Free 0 $) | 7 $/mes |
| 1.000 | 0 € | Starter 7 $ | 7 $/mes |
| 10.000 | 0 € | Starter 7 $ | 7 $/mes |
| 100.000 | 0 € | Starter 7 $; Standard 25 $ si la memoria no alcanza | 7–25 $/mes + tráfico |

**Memoria (medida en la v2.2):** pico total del contenedor de **381 MB** con arranque en frío + 5.000 usuarios simulados. El lector de Copernicus tiene un tope (`COPERNICUS_MAX_MB`, 330 MB) y, si lo pasa, se corta solo él. Antes: Node.js llegó a 253–276 MB en las pruebas con miles de usuarios. El proceso de Copernicus ocupó 182 MB con datos sintéticos; con los reales puede ser algo más. Juntos rozan los 512 MB de Starter solo si coinciden un pico de tráfico y una lectura de Copernicus.

- Si en Render → **Events** aparece «Out of memory» o reinicios, cambia a Standard.
- **No lo he podido medir en Render.**

## 6. Claves: cómo conseguirlas (todas gratuitas)

| Variable | Dónde | Notas |
|---|---|---|
| `COPERNICUS_USERNAME` y `COPERNICUS_PASSWORD` | https://marine.copernicus.eu → *Register*. Confirma el correo y usa ese usuario y contraseña. | Gratuito; uso comercial permitido |
| `AEMET_API_KEY` | https://opendata.aemet.es → *Obtención de API Key*. Llega por correo. | Gratuita |
| `CONTACT_EMAIL` | Tu correo | MET Norway lo exige |
| `STORMGLASS_API_KEY` | Opcional, de pago | Déjala vacía |

Se ponen en **Render → tu servicio → Environment**. Nunca en GitHub. El servidor no las envía al navegador ni las escribe en los registros; hay pruebas automáticas que lo comprueban.

## 7. Atribución obligatoria

La ficha muestra, en «Fuentes y precisión de los datos», el proveedor real de cada dato con su mención:

- «Generado con información del Servicio Marino Copernicus de la UE»
- «Oleaje: NOAA WaveWatch III, distribuido por PacIOOS»
- «Datos de MET Norway» (CC BY 4.0)
- «Información elaborada por la Agencia Estatal de Meteorología»

El pie de la web también los cita. No quites esas líneas.

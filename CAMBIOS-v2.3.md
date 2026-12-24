# MARCHECK v2.3: actualización dos veces al día, mejor fuente por parámetro y carga inmediata (20-12-2026)

## 1. Windguru: no se integra (sus condiciones no lo permiten)

Revisé las **condiciones oficiales de la API de Windguru** (versión 2026-10, `windguru.cz/help.php?sec=apiterms`):

- La API (`api.windguru.cz`) es el único acceso autorizado a sus datos. Las condiciones generales prohíben descargar el contenido de la web con programas automáticos.
- El apartado 2 de las condiciones de la API **prohíbe** expresamente «usar los datos en un servicio cuyo contenido principal sean previsiones meteorológicas o de viento… (una app, web, bot o similar), gratuito o de pago».
- También prohíbe redistribuir los datos y crear archivos con ellos.
- Solo permite servicios cuyo producto principal sea otro (una escuela de kite, un camping…).

**MARCHECK es una web cuyo contenido principal son previsiones del mar y del viento**, así que usar Windguru incumpliría sus condiciones, aunque se pagara un plan. Por eso **no he integrado Windguru** ni he leído su web con programas. Si quieres usarlo, la vía es pedir un permiso escrito a `api@windguru.cz`. Con ese permiso, añadir el proveedor es sencillo, porque la pasarela de datos ya admite proveedores nuevos (ver `ACTUALIZAR.md`, apartado 5).

**Lo que sí se combina, todo con acceso autorizado:** Copernicus Marine, MET Norway, AEMET y NOAA.

## 2. Actualización solo a las 00:00 y a las 12:00

- **Horario:** `server/data/schedule.js` calcula las horas en hora peninsular, con el cambio de hora incluido. Se cambia con `UPDATE_HOURS`.
- **Rondas:** cada minuto se comprueba si alguna ubicación tiene datos anteriores a la última hora programada.
  - Justo después de las 00:00 y de las 12:00 se renuevan **todas** de una vez: mar (Copernicus, una sola lectura para las 614 ubicaciones), tiempo (MET Norway) y el complemento de AEMET (una consulta por municipio).
  - Entre dos horas **no se consulta a ningún proveedor**: leer una ficha nunca provoca una consulta.
- **Excepciones:**
  - **Arranque sin caché:** se descarga una vez. Con el disco persistente opcional de Render esto no ocurre.
  - **Zona nueva fuera del catálogo** (coordenadas o búsqueda en vivo): se pide una vez y después entra en las rondas.
  - **Reintento tras un fallo:** a los 10, 30, 70 y 150 minutos y luego cada 2 h, hasta conseguirlo o hasta la siguiente hora. Mientras tanto se muestra la **última copia válida con su antigüedad**.
- **Margen de la previsión:** Copernicus se lee hasta +74 h y MET Norway da varios días. Aunque falle una ronda entera, la ficha sigue cubriendo la hora actual y las 49 h siguientes.

## 3. Mejor fuente por parámetro (sin duplicar consultas)

| Parámetro | Fuente | Si falta |
|---|---|---|
| Olas: altura, dirección y periodo; mar de fondo | Copernicus IBI | Copernicus global → NOAA |
| Temperatura del agua, corrientes | Copernicus IBI | Copernicus global; con NOAA, «No disponible» |
| Mareas | Copernicus IBI (nivel del mar con marea) | «No disponible» |
| Viento, rachas, dirección, temperatura del aire | MET Norway | AEMET, para esa misma hora |
| **Probabilidad de lluvia** | **AEMET** (MET Norway no la da en España) | «No disponible» |

- La combinación es **hora a hora**: solo se toma de AEMET lo que MET Norway no da para esa hora.
- La ficha indica en «Fuentes» qué parámetro viene de AEMET.
- AEMET se consulta **una vez por municipio** (330 municipios cubren las 605 zonas con municipio) y se comparte.
- Nunca se rellena un dato con otro inventado.

## 4. Caché y carga inmediata

- La web muestra siempre la última actualización guardada.
- **Portada:** «Datos de las 12:00 (hace 3 h). Se actualiza a las 00:00 y 12:00; próxima actualización a las 00:00».
- **Ficha:** en «Fuentes», la hora de cada fuente y el horario.
- La página abierta se pone al día sola unos minutos después de cada actualización (y cada 3 min mientras falte algún dato), sin recargar a mano.
- Si el servidor no responde, la web lo explica y reintenta.
- **Disco persistente** (opcional, 0,25 $/mes por 1 GB en Render, ver `render.yaml`): con él, la caché sobrevive a reinicios y despliegues y los datos aparecen al instante.

## 5. Memoria

Para que todo quepa en 512 MB:
- Se han quitado las copias duplicadas de MET Norway y AEMET.
- AEMET guarda una entrada por municipio.
- Copernicus devuelve sus datos por columnas, unas 3 veces más pequeños.
- Node.js usa `MALLOC_ARENA_MAX=2` y una generación joven pequeña.

Resultado: Node.js pasa de 334 a **235 MB**.

## 6. Pruebas realizadas (servidor en producción contra el simulador de proveedores)

| Prueba | Resultado |
|---|---|
| `npm test` | **68 de 68** (3 nuevas del horario) |
| Horario: dos días simulados minuto a minuto con usuarios leyendo sin parar | Consultas solo a las **10:30 (arranque sin caché), 12:00 y 00:00**: 1 carga inicial + 4 rondas, ninguna al leer |
| Horas en hora peninsular, también en los días del cambio de hora | Correcto |
| Ronda fallida | Se conserva la última copia válida; reintentos a los 0, 10, 30, 70 y 150 min; nunca desaparecen los datos |
| Servidor real con «horas» cada 30 s | Ninguna consulta entre dos horas (aunque se lea la web); al llegar la hora, ronda completa |
| Arranque sin caché (hora real: 12:00) | Mar 614/614 en 3 s; tiempo 614/614 en 41 s; AEMET 330 municipios (605 zonas) en 105 s |
| **Reinicio con caché guardada** | Los 85 destacados con datos **en 94 ms** y **0 consultas** a proveedores |
| **Completitud:** 85 destacados + 300 playas al azar | 385/385 con datos y previsión de 40 h o más; mareas del día en las 385. En la hora actual no falta ningún parámetro de los cuatro modos, salvo la probabilidad de lluvia en 9 lugares sin código de municipio (AEMET no la da): se muestra «No disponible» |
| Carga: 5.000 usuarios (28.000 peticiones) | 0 errores; p50 82 ms; p95 417 ms |
| **Memoria total del contenedor** (Node + Copernicus) | Arranque: 284 MB; **peor caso** (carga + lecturas de Copernicus por zonas nuevas): **366 MB** (< 512 MB) |
| Cuatro modos × iPhone, Android (vertical y horizontal) y escritorio | 20 de 20 con datos; 0 llamadas del navegador a proveedores; 0 errores JS |
| La API responde con la página 502 de Render | La web lo explica, reintenta y se recupera sola |

**No he podido probar desde aquí:**
- Copernicus y AEMET con **tus** credenciales. Compruébalo con `/api/diagnostico` tras desplegar.
- El funcionamiento en Render en sí. En el plan **Free**, Render duerme la web tras 15 minutos sin visitas; si está dormida a las 00:00 o a las 12:00, la ronda se hace al despertar. Para que se cumpla el horario exacto hace falta un plan que no se duerma (Starter, 7 $/mes).

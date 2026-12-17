# Cómo publicar MARCHECK gratis en Internet

Tiempo estimado: unos 20 minutos. No necesitas programar ni instalar nada en tu ordenador.

Usaremos dos servicios gratuitos:
- **GitHub**: guarda los archivos de MARCHECK.
- **Render**: los publica en Internet con una dirección `https://…onrender.com`.

---

## Paso 1 · Crear una cuenta en GitHub y subir los archivos

1. Entra en https://github.com y crea una cuenta gratuita (o inicia sesión).
2. Arriba a la derecha pulsa **«+» → «New repository»**.
3. Nombre: `marcheck`. Déjalo **Public** (o Private, también funciona). Pulsa **«Create repository»**.
4. En la página que aparece, pulsa el enlace **«uploading an existing file»**.
5. Descomprime en tu ordenador el archivo **MARCHECK-publicar.zip** y **arrastra todo el contenido de la carpeta** (las carpetas `server`, `public`, `data` y los archivos sueltos) a la ventana de GitHub.
   - Arrastra el *contenido* de la carpeta, no la carpeta entera: `package.json` debe quedar en la raíz.
   - Los archivos que empiezan por punto (`.dockerignore`, `.gitignore`, `.env.example`) a veces no se ven en el Mac. No pasa nada si no se suben.
6. Abajo, pulsa **«Commit changes»**. Espera a que terminen de subir.

## Paso 2 · Publicar en Render

1. Entra en https://render.com y pulsa **«Get Started»**. Regístrate con tu cuenta de GitHub (es lo más sencillo).
2. En el panel, pulsa **«New +» → «Blueprint»**.
3. Elige tu repositorio `marcheck` (si no aparece, pulsa «Configure GitHub» y dale acceso).
4. Render lee el archivo `render.yaml` y prepara el servicio **marcheck** en el plan **Starter** (7 $/mes; puedes cambiarlo a **Free** en esa misma pantalla, ver más abajo). Te pedirá: **CONTACT_EMAIL** (tu correo; MET Norway lo exige), **COPERNICUS_USERNAME** y **COPERNICUS_PASSWORD** (tu cuenta gratuita de https://marine.copernicus.eu), **AEMET_API_KEY** (gratuita) y **STORMGLASS_API_KEY** (opcional y de pago: déjala vacía). Ver `PROVEEDORES.md`. La primera construcción tarda unos minutos porque instala Python y la herramienta de Copernicus.
5. Pulsa **«Apply»**. La primera publicación tarda unos 3–5 minutos.
6. Cuando ponga **«Live»**, abre la dirección que te da Render, por ejemplo `https://marcheck.onrender.com`.

> **Si el nombre `marcheck` ya está ocupado** en Render, tu dirección será otra (p. ej. `https://marcheck-abcd.onrender.com`). En ese caso ve a tu servicio → **Environment** → cambia **SITE_URL** por tu dirección real y pulsa **Save** (se republica solo). Esta dirección se usa en el sitemap y en las etiquetas para Google.

### Comprobación rápida (1 minuto)

Abre estas direcciones (cambiando el dominio por el tuyo):
- `https://TU-DIRECCIÓN/` → la web, **sin** la franja naranja de «MODO DEMOSTRACIÓN».
- `https://TU-DIRECCIÓN/api/status` → debe decir `"demo":false` y, en `weather`, `marine` y `warnings`, un `lastOk` con número (no `null`). La primera vez puede tardar 1–2 minutos en llenarse.
- `https://TU-DIRECCIÓN/robots.txt` y `https://TU-DIRECCIÓN/sitemap.xml` → deben mostrar tu dirección.
- Busca «Cofete», «Riazor» o «Punta Jandía» y abre una ficha.

## Paso 3 · Instalarla en el móvil (PWA)

- **Android (Chrome):** abre la web → aparece el botón **«Instalar app»** arriba (o menú ⋮ → «Instalar aplicación»).
- **iPhone (Safari):** botón **Compartir** → **«Añadir a pantalla de inicio»**.

## Paso 4 · Que Google la encuentre (opcional, recomendado)

1. Entra en https://search.google.com/search-console y pulsa **«Añadir propiedad» → «Prefijo de la URL»** con tu dirección (`https://marcheck.onrender.com/`).
2. Elige el método **«Etiqueta HTML»**. Google te da algo como `<meta name="google-site-verification" content="AbCdEf123…">`. Copia **solo** el valor de `content`.
3. En Render → tu servicio → **Environment** → **Add Environment Variable**: nombre `GOOGLE_SITE_VERIFICATION`, valor el código copiado. **Save**.
4. Cuando se republique (1–3 min), vuelve a Search Console y pulsa **«Verificar»**.
5. En Search Console → **Sitemaps**, escribe `sitemap.xml` y pulsa **Enviar**.

Google suele tardar entre unos días y unas semanas en mostrar una web nueva.

---

## Lo que debes saber del plan gratuito

- **Se duerme si nadie la usa.** Render apaga las webs gratuitas tras **15 minutos sin visitas**. La siguiente visita tarda **alrededor de un minuto** en cargar (Render muestra una pantalla de espera) y MARCHECK descarga entonces datos nuevos. Mientras está dormida no se actualizan los datos, pero nadie los está viendo: al despertar se piden otra vez. Render no permite mantenerla despierta artificialmente; si necesitas que responda siempre al instante, su plan de pago más básico elimina la espera.
- **750 horas gratis al mes**, suficientes para una web.
- **Todos los proveedores de datos son gratuitos** (Copernicus Marine, NOAA, MET Norway y AEMET). No hace falta contratar nada para los datos. Ver `PROVEEDORES.md`.
- Hay que mantener la mención a las fuentes (Copernicus Marine, NOAA, MET Norway, AEMET, IGN, OpenStreetMap), que ya aparece en el pie de la web.

## Usar tu propio dominio (opcional)

Si compras un dominio (p. ej. `marcheck.es`), en Render → tu servicio → **Settings → Custom Domains** sigue las instrucciones para apuntarlo. Después cambia **SITE_URL** a `https://marcheck.es` y vuelve a enviar el sitemap en Search Console.

## Actualizar la web más adelante

Sube los archivos nuevos a GitHub (mismo método del paso 1, sobrescribiendo). Render la republica sola en unos minutos.

## Si algo falla

- **La web muestra «Datos temporalmente no disponibles»:** abre `/api/status` y mira `data.providers`: verás qué proveedor está «open» (en pausa), por qué (`breaker.lastError`) y hasta cuándo (`breaker.openUntil`). En Render, pestaña **Logs**, busca «EN PAUSA» o «AVISO». Ver `ACTUALIZAR.md` → «Revisar los registros de Render».
- **Render dice «Deploy failed»:** abre **Logs** y comprueba que `package.json`, `Dockerfile` y las carpetas `server`, `public` y `data` están en la raíz del repositorio.
- **No puedo instalarla en el móvil:** debe abrirse con `https://` (Render ya lo da). En iPhone, solo desde Safari.

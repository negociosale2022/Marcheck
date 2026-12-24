# MARCHECK — imagen para publicar (Render u otro servicio con Docker).
# · Node.js 22 sirve la web y la API.
# · Python 3.13 con Copernicus Marine Toolbox lee los datos marinos en un proceso aparte, que se lanza cuando toca
#   y termina al acabar (así su memoria se libera).
FROM node:22-bookworm-slim AS node
FROM python:3.13-slim

# Node.js (solo el ejecutable: MARCHECK no tiene dependencias de npm)
COPY --from=node /usr/local/bin/node /usr/local/bin/node

ENV NODE_ENV=production \
    PORT=8080 \
    MALLOC_ARENA_MAX=2 \
    PYTHON=/opt/venv/bin/python \
    PIP_NO_CACHE_DIR=1 \
    PYTHONDONTWRITEBYTECODE=1

WORKDIR /app
COPY server/copernicus/requirements.txt ./server/copernicus/requirements.txt
RUN python -m venv /opt/venv \
 && /opt/venv/bin/pip install --upgrade pip \
 && /opt/venv/bin/pip install -r server/copernicus/requirements.txt \
 && /opt/venv/bin/python -c "import copernicusmarine, xarray, numpy, dask; print('Copernicus Marine Toolbox', copernicusmarine.__version__)" \
 && node --version

COPY package.json ./
COPY server ./server
COPY public ./public
# Catálogo completo: 85 destacados + playas y calas (IGN, AEMET, OSM) + localidades costeras (INE)
COPY data/catalog.json data/beaches.json data/localities.json ./data/

# Usuario sin privilegios; el Toolbox guarda su caché de metadatos en su directorio personal
RUN useradd --create-home --uid 1000 marcheck && mkdir -p /var/data && chown -R marcheck:marcheck /app/data /var/data
USER marcheck
ENV HOME=/home/marcheck

EXPOSE 8080
HEALTHCHECK --interval=60s --timeout=5s CMD node -e "fetch('http://localhost:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
# Memoria de Node.js acotada para servidores de 512 MB (deja sitio al proceso de Copernicus).
# MALLOC_ARENA_MAX=2 y una generación joven pequeña evitan que el proceso retenga memoria ya liberada.
CMD ["node", "--max-old-space-size=224", "--max-semi-space-size=4", "server/index.js"]

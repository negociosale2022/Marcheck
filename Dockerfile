# MARCHECK — imagen para publicar (Render, Koyeb, Fly.io, Cloud Run o cualquier servidor con Docker)
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8080
COPY package.json ./
COPY server ./server
COPY public ./public
# Catálogo completo: lugares destacados + playas y calas (IGN, AEMET, OSM) + localidades costeras (INE)
COPY data/catalog.json data/beaches.json data/localities.json ./data/
RUN chown -R node:node /app/data
USER node
EXPOSE 8080
HEALTHCHECK --interval=60s --timeout=5s CMD wget -qO- http://localhost:${PORT}/healthz || exit 1
CMD ["node", "server/index.js"]

// Configuración por variables de entorno (ver .env.example y PROVEEDORES.md).
const num = (v, d) => (v !== undefined && v !== '' && !Number.isNaN(Number(v)) ? Number(v) : d);

export const config = {
  port: num(process.env.PORT, 8080),
  demo: process.env.MARCHECK_DEMO === '1',           // datos ficticios SOLO para pruebas locales
  siteUrl: (process.env.SITE_URL || '').replace(/\/+$/, ''), // p. ej. https://marcheck.onrender.com (para SEO)
  // Catálogo (parte del proyecto) y caché de datos (puede ir en un disco persistente de Render)
  catalogDir: process.env.CATALOG_DIR || new URL('../data/', import.meta.url).pathname,
  dataDir: process.env.DATA_DIR || new URL('../data/', import.meta.url).pathname,

  // ---- Proveedores de datos (todas las consultas las hace el servidor; las claves nunca llegan al navegador) ----
  // Mar: Copernicus Marine (gratuito con registro) → Stormglass (opcional, de pago) → NOAA WaveWatch III (gratuito).
  copernicusUser: process.env.COPERNICUS_USERNAME || '',
  copernicusPassword: process.env.COPERNICUS_PASSWORD || '',
  // Datos sintéticos de Copernicus SOLO para las pruebas automáticas (exige MARCHECK_TEST=1)
  copernicusFake: process.env.COPERNICUS_FAKE === '1' && process.env.MARCHECK_TEST === '1',
  python: process.env.PYTHON || 'python3',
  copernicusTimeoutMs: num(process.env.COPERNICUS_TIMEOUT_MS, 10 * 60000),
  // Memoria máxima del proceso de lectura de Copernicus (si la pasa, se corta él y no el servidor)
  copernicusMaxMB: num(process.env.COPERNICUS_MAX_MB, 330),
  stormglassKey: process.env.STORMGLASS_API_KEY || '',
  stormglassDaily: num(process.env.STORMGLASS_DAILY_REQUESTS, 500),
  noaa: process.env.NOAA !== '0',
  // Tiempo: MET Norway (gratuito) → AEMET OpenData (gratuito con clave).
  metno: process.env.METNO !== '0',
  metnoPerSecond: num(process.env.METNO_PER_SECOND, 8),
  aemetKey: process.env.AEMET_API_KEY || '',
  weatherOrder: (process.env.WEATHER_PROVIDERS || 'metno,aemet').split(',').map((x) => x.trim()),
  marineOrder: (process.env.MARINE_PROVIDERS || 'copernicus,copernicus-global,stormglass,noaa').split(',').map((x) => x.trim()),
  // Direcciones de los proveedores (solo para pruebas con el simulador)
  urls: {
    metno: process.env.METNO_URL || '', aemet: process.env.AEMET_URL || '', stormglass: process.env.STORMGLASS_URL || '',
    noaa: process.env.NOAA_URL || '', copernicusFake: process.env.COPERNICUS_FAKE_URL || '',
  },

  // Cada cuánto se renueva cada ubicación. El oleaje se recalcula en origen pocas veces al día; el tiempo, cada hora.
  marineRefreshMin: num(process.env.MARINE_REFRESH_MIN, 360), // Copernicus IBI publica 2 veces al día
  weatherRefreshMin: num(process.env.WEATHER_REFRESH_MIN, 60),
  warningsRefreshMin: num(process.env.WARNINGS_REFRESH_MIN, 15),
  schedulerTickMs: num(process.env.SCHEDULER_TICK_MS, 60000),
  // Horas de actualización de los datos (hora peninsular). Fuera de ellas no se consulta a ningún proveedor,
  // salvo zonas nuevas fuera del catálogo (una vez) y reintentos tras un fallo.
  updateHours: (process.env.UPDATE_HOURS || '0,12').split(',').map(Number).filter((h) => h >= 0 && h < 24),
  updateTz: process.env.UPDATE_TZ || 'Europe/Madrid',
  // Solo pruebas automáticas: «horas» cada N minutos (exige MARCHECK_TEST=1)
  test: process.env.MARCHECK_TEST === '1', // pruebas automáticas contra el simulador (nunca en la web pública)
  updateEveryMin: process.env.MARCHECK_TEST === '1' ? num(process.env.UPDATE_EVERY_MIN, 0) : 0,
  forecastDays: 3,

  // Zonas fuera del catálogo (coordenadas, resultados en vivo): límites para que nadie agote los cupos.
  dynamicPerIpPerDay: num(process.env.NEW_ZONES_PER_IP_PER_DAY, 60),
  dynamicPerDay: num(process.env.NEW_ZONES_PER_DAY, 3000),
  // Peticiones por minuto y usuario (IP) a las fichas. Las fichas salen de la caché: el límite solo frena abusos.
  pointPerIpPerMin: num(process.env.REQUESTS_PER_IP_PER_MIN, 60),

  // A partir de estas antigüedades los datos se marcan como desactualizados.
  // Con dos actualizaciones al día, un dato es «actual» hasta 13 h (una ronda + margen); después se marca como antiguo
  staleMarineH: 13,
  staleWeatherH: 13,
  staleWarningsH: 2,
  // Más allá de esta antigüedad, una previsión ya no se muestra (se informa de la última actualización disponible).
  maxMarineH: num(process.env.MAX_MARINE_AGE_H, 48),
  maxWeatherH: num(process.env.MAX_WEATHER_AGE_H, 48),

  // Avisos AEMET (RSS público de Meteoalerta, sin clave).
  aemetRssUrl: process.env.AEMET_RSS_URL || 'https://www.aemet.es/documentos_d/eltiempo/prediccion/avisos/rss/CAP_AFAE_wah_RSS.xml',

  contactEmail: process.env.CONTACT_EMAIL || '',
  userAgent: 'MARCHECK/2.0 ' + (process.env.CONTACT_EMAIL ? `(${process.env.CONTACT_EMAIL})` : '(+https://github.com/)'),
};

// Zona de cobertura: España (península, Baleares, Canarias, Ceuta y Melilla).
export const SPAIN_BOUNDS = { minLat: 27.4, maxLat: 44.2, minLon: -18.6, maxLon: 4.6 };

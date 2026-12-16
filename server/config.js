// Configuración por variables de entorno. Valores por defecto pensados para el plan gratuito de Open-Meteo.
const num = (v, d) => (v !== undefined && v !== '' && !Number.isNaN(Number(v)) ? Number(v) : d);

export const config = {
  port: num(process.env.PORT, 8080),
  demo: process.env.MARCHECK_DEMO === '1',           // datos ficticios SOLO para pruebas locales
  siteUrl: (process.env.SITE_URL || '').replace(/\/+$/, ''), // p. ej. https://marcheck.onrender.com (para SEO)
  dataDir: process.env.DATA_DIR || new URL('../data/', import.meta.url).pathname,

  // Open-Meteo. Sin clave: uso no comercial (límite ~10.000 llamadas/día). Con clave: plan comercial.
  openMeteoKey: process.env.OPEN_METEO_API_KEY || '',
  // Cada cuánto se refresca el catálogo. El oleaje/temperatura del mar se recalcula en origen pocas veces al día;
  // el tiempo atmosférico, cada hora. No tiene sentido pedir más a menudo.
  marineRefreshMin: num(process.env.MARINE_REFRESH_MIN, 180),
  weatherRefreshMin: num(process.env.WEATHER_REFRESH_MIN, 60),
  warningsRefreshMin: num(process.env.WARNINGS_REFRESH_MIN, 15),
  forecastDays: 3,
  batchSize: 50,

  // Puntos libres del mapa (tocar el mar): se agrupan en celdas de 0,1° (~11 km) y se cachean.
  pointGridDeg: 0.1,
  pointTtlMin: num(process.env.POINT_TTL_MIN, 60),
  pointCacheMax: 3000,
  // Presupuesto diario de ubicaciones consultadas para puntos libres (cada una = 2 llamadas a Open-Meteo).
  pointDailyBudget: num(process.env.POINT_DAILY_BUDGET, 2500),
  pointPerIpPerMin: 20,

  // A partir de estas antigüedades los datos se marcan como desactualizados.
  staleMarineH: 9,
  staleWeatherH: 3,
  staleWarningsH: 2,

  // Avisos AEMET (RSS público de Meteoalerta, sin clave).
  aemetRssUrl: process.env.AEMET_RSS_URL || 'https://www.aemet.es/documentos_d/eltiempo/prediccion/avisos/rss/CAP_AFAE_wah_RSS.xml',

  userAgent: 'MARCHECK/1.0 (+contacto: ' + (process.env.CONTACT_EMAIL || 'sin-configurar') + ')',
};

// Zona de cobertura: España (península, Baleares, Canarias, Ceuta y Melilla).
export const SPAIN_BOUNDS = { minLat: 27.4, maxLat: 44.2, minLon: -18.6, maxLon: 4.6 };

// Crea los proveedores activos según la configuración y explica en el registro qué falta.
// Ninguno es de pago salvo Stormglass (opcional). No se usa Open-Meteo.
import { metnoProvider } from './providers/metno.js';
import { aemetProvider } from './providers/aemet.js';
import { copernicusProvider } from './providers/copernicus.js';
import { noaaProvider } from './providers/noaa.js';
import { stormglassProvider } from './providers/stormglass.js';
import { demoProvider } from './providers/demo.js';

export const lastCopernicus = []; // últimas lecturas (para /api/status)

export function buildProviders(config, log = console.log) {
  if (config.demo) return { providers: [demoProvider()], chains: { marine: ['demo'], weather: ['demo'], extra: [] } };
  const ua = config.userAgent, u = config.urls, list = [];
  // Tiempo
  if (config.metno) {
    if (!config.contactEmail) log('AVISO: falta CONTACT_EMAIL. MET Norway exige identificar la aplicación con un contacto; configúralo para no ser bloqueado.');
    list.push(metnoProvider({ userAgent: ua, url: u.metno || undefined, perSecond: config.test ? config.metnoPerSecond : Math.min(15, config.metnoPerSecond) })); // MET Norway: < 20/s (pruebas: simulador)
  }
  if (config.aemetKey) list.push(aemetProvider({ apiKey: config.aemetKey, userAgent: ua, base: u.aemet || undefined, ...(config.test ? { perSecond: 200, perMinute: 100000 } : {}) }));
  else log('AVISO: falta AEMET_API_KEY. Sin ella no hay alternativa a MET Norway para el tiempo (clave gratuita en opendata.aemet.es).');
  // Mar
  const cm = { username: config.copernicusUser, password: config.copernicusPassword, python: config.python, fake: config.copernicusFake, fakeUrl: u.copernicusFake, timeoutMs: config.copernicusTimeoutMs, maxMB: config.copernicusMaxMB, onStats: (st) => { lastCopernicus.unshift(st); lastCopernicus.length = Math.min(lastCopernicus.length, 5); log(`Copernicus ${st.region}: ${st.points} puntos en ${st.seconds} s (${st.mode}, ${st.reads} lecturas, pico ${st.peakMB} MB)${st.warnings.length ? ' · avisos: ' + st.warnings.join(' | ') : ''}`); } };
  if (config.copernicusUser || config.copernicusFake) {
    list.push(copernicusProvider({ ...cm, region: 'ibi' }));
    list.push(copernicusProvider({ ...cm, region: 'global' }));
  } else log('AVISO: faltan COPERNICUS_USERNAME y COPERNICUS_PASSWORD (registro gratuito en marine.copernicus.eu). Sin ellas, el oleaje solo llega de NOAA (modelo grueso) y no hay temperatura del agua, corrientes ni mareas.');
  if (config.stormglassKey) list.push(stormglassProvider({ apiKey: config.stormglassKey, dailyRequests: config.stormglassDaily, url: u.stormglass || undefined }));
  if (config.noaa) list.push(noaaProvider({ userAgent: ua, mirrors: u.noaa ? [{ base: u.noaa, id: 'ww3_global' }] : undefined }));
  const ids = new Set(list.map((p) => p.id));
  const chains = { weather: config.weatherOrder.filter((id) => ids.has(id)), marine: config.marineOrder.filter((id) => ids.has(id)),
    // Complemento por parámetro: AEMET da la probabilidad de lluvia (y rachas más lejanas) que MET Norway no da en España
    extra: ids.has('aemet') ? ['aemet'] : [] };
  log(`Proveedores de tiempo: ${chains.weather.join(' → ') || 'NINGUNO'}. Proveedores de mar: ${chains.marine.join(' → ') || 'NINGUNO'}. Complemento por parámetro: ${chains.extra.join(', ') || 'ninguno'}.`);
  if (!chains.marine.length) log('ERROR: no hay ningún proveedor de datos marinos activo.');
  if (!chains.weather.length) log('ERROR: no hay ningún proveedor de tiempo activo.');
  return { providers: list, chains };
}

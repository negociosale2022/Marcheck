// MARCHECK — código común (servidor y navegador) para montar la ficha a partir de las series de los proveedores.
// IMPORTANTE: son PREVISIONES DE MODELO, no mediciones. Lo que un proveedor no da queda vacío («Sin datos»).
import { distKm } from './search.js';

export const MARINE_MAX_KM = 15; // por defecto, datos de mar más lejanos no se usan para un lugar
export const POINT_GRID_DEG = 0.1;
// Celda del punto y, si es tierra, anillos de celdas vecinas (≈10 y ≈20 km)
export const RINGS = [[[0, 0]],
  [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]],
  [[2, 0], [-2, 0], [0, 2], [0, -2], [2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [-1, 2], [1, -2], [-1, -2], [2, 2], [2, -2], [-2, 2], [-2, -2]]];

export function mergeSeries(marine, weather) {
  const byT = new Map();
  for (const s of marine?.series || []) byT.set(s.t, { ...s });
  for (const s of weather?.series || []) byT.set(s.t, { ...(byT.get(s.t) || { t: s.t }), ...s });
  return [...byT.values()].sort((a, b) => a.t - b.t);
}

// Parte de la ficha que sale de los datos: hora actual, próximas horas y distancia a los puntos de la malla.
// marineIn.maxKm: distancia máxima admitida por ese proveedor (los modelos gruesos se indican con su distancia real).
export function viewData(place, marineIn, weather, nowMs = Date.now()) {
  const nowT = nowMs / 1000;
  const maxKm = marineIn?.maxKm ?? MARINE_MAX_KM;
  const farKm = marineIn?.hasData && marineIn.gridLat != null ? distKm(place.lat, place.lon, marineIn.gridLat, marineIn.gridLon) : 0;
  const marine = farKm > maxKm ? null : marineIn;
  const all = mergeSeries(marine, weather);
  const idx = all.findLastIndex((s) => s.t <= nowT);
  // sin datos si la serie no cubre la hora actual. Si un modelo da una variable cada 3 h (oleaje global), se toma
  // su último paso de modelo de las 3 h anteriores; nunca se interpola ni se rellena con otra fuente.
  let now = null;
  if (idx >= 0 && nowT - all[idx].t < 3 * 3600) {
    now = { ...all[idx] };
    for (let k = idx - 1; k >= 0 && nowT - all[k].t < 3 * 3600; k--) for (const [key, v] of Object.entries(all[k])) if (now[key] == null && v != null) now[key] = v;
  }
  const hours = all.filter((s) => s.t >= nowT - 26 * 3600 && s.t <= nowT + 49 * 3600);
  const gm = marine?.hasData && marine.gridLat != null ? { lat: marine.gridLat, lon: marine.gridLon, km: +distKm(place.lat, place.lon, marine.gridLat, marine.gridLon).toFixed(1) } : null;
  const gw = weather?.hasData && weather.gridLat != null ? { lat: weather.gridLat, lon: weather.gridLon, km: +distKm(place.lat, place.lon, weather.gridLat, weather.gridLon).toFixed(1) } : null;
  return {
    now: now && { ...now, marineAvailable: !!marine?.hasData, weatherAvailable: !!weather?.hasData },
    hours,
    grid: { marine: gm, weather: gw, marineRejectedKm: farKm > maxKm ? +farKm.toFixed(1) : null },
  };
}

export const cellOf = (lat, lon, g = POINT_GRID_DEG) => ({ lat: +(Math.round(lat / g) * g).toFixed(3), lon: +(Math.round(lon / g) * g).toFixed(3) });
export const ringPoints = (ring, c, g = POINT_GRID_DEG) => ring.map(([a, b]) => ({ lat: +(c.lat + a * g).toFixed(3), lon: +(c.lon + b * g).toFixed(3) }));

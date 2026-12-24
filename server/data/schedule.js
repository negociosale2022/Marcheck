// MARCHECK — horario de actualización de los datos: SOLO a las horas fijadas (por defecto 00:00 y 12:00, hora
// peninsular española, con el cambio de hora incluido). Entre una actualización y la siguiente, todo sale de la caché.
//
//   lastSlot(now)  → instante (ms) de la última actualización programada ≤ now
//   nextSlot(now)  → instante (ms) de la próxima
//
// Solo para pruebas automáticas (MARCHECK_TEST=1) se puede usar UPDATE_EVERY_MIN para tener «horas» cada N minutos.

// Hora local (zona IANA) → milisegundos UTC
export function zonedToEpoch(y, mo, d, h, tz) {
  const guess = Date.UTC(y, mo - 1, d, h);
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(guess));
  const g = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  const asLocal = Date.UTC(+g.year, +g.month - 1, +g.day, +g.hour, +g.minute);
  return guess - (asLocal - guess);
}

function localDate(ms, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day };
}

export function makeSchedule({ hours = [0, 12], tz = 'Europe/Madrid', everyMin = 0 } = {}) {
  hours = [...new Set(hours)].sort((a, b) => a - b);
  if (everyMin > 0) {
    const step = everyMin * 60000;
    return { hours, tz, everyMin, lastSlot: (now = Date.now()) => Math.floor(now / step) * step, nextSlot: (now = Date.now()) => Math.floor(now / step) * step + step, label: (ms) => new Date(ms).toISOString().slice(11, 19) };
  }
  // Las horas candidatas de ayer, hoy y mañana (hora local), convertidas a UTC
  const around = (now) => {
    const out = [];
    for (const dd of [-1, 0, 1]) {
      const { y, m, d } = localDate(now + dd * 86400e3, tz);
      for (const h of hours) out.push(zonedToEpoch(y, m, d, h, tz));
    }
    return [...new Set(out)].sort((a, b) => a - b);
  };
  const fmt = new Intl.DateTimeFormat('es-ES', { timeZone: tz, hour: '2-digit', minute: '2-digit' });
  return {
    hours, tz, everyMin: 0,
    lastSlot: (now = Date.now()) => around(now).filter((t) => t <= now).pop(),
    nextSlot: (now = Date.now()) => around(now).find((t) => t > now),
    label: (ms) => fmt.format(new Date(ms)),
  };
}

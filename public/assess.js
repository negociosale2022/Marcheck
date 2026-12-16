// MARCHECK — clasificación de datos y valoraciones orientativas por modalidad.
// Módulo puro (sin DOM): lo usan el navegador y las pruebas de Node.
// Ninguna valoración garantiza la seguridad: son orientaciones basadas en previsiones.

export const LEVEL = { GOOD: 'good', FAIR: 'fair', POOR: 'poor', NONE: 'none' };

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

export function windLabel(kmh) {
  if (!isNum(kmh)) return null;
  if (kmh < 10) return { text: 'VIENTO FLOJO', level: LEVEL.GOOD, hint: 'Apenas se nota.' };
  if (kmh < 20) return { text: 'BRISA SUAVE', level: LEVEL.GOOD, hint: 'Agradable; apenas molesta.' };
  if (kmh < 30) return { text: 'VIENTO MODERADO', level: LEVEL.FAIR, hint: 'Levanta arena y hace volar objetos ligeros.' };
  if (kmh < 40) return { text: 'VIENTO FRESCO', level: LEVEL.FAIR, hint: 'Molesto en la arena; el mar se pica.' };
  if (kmh < 62) return { text: 'FUERTE VIENTO', level: LEVEL.POOR, hint: 'Muy molesto; los objetos ligeros salen volando.' };
  return { text: 'TEMPORAL DE VIENTO', level: LEVEL.POOR, hint: 'Viento muy fuerte. Evita actividades en el agua.' };
}

export function gustLabel(kmh) {
  if (!isNum(kmh)) return null;
  if (kmh < 30) return { text: 'RACHAS SUAVES', level: LEVEL.GOOD, hint: 'Sin golpes de viento notables.' };
  if (kmh < 50) return { text: 'RACHAS MODERADAS', level: LEVEL.FAIR, hint: 'Golpes de viento puntuales.' };
  if (kmh < 70) return { text: 'RACHAS FUERTES', level: LEVEL.POOR, hint: 'Golpes de viento que pueden arrastrar objetos.' };
  return { text: 'RACHAS MUY FUERTES', level: LEVEL.POOR, hint: 'Rachas peligrosas.' };
}

// Altura significativa de ola (m). Término entre paréntesis: escala Douglas aproximada.
export function seaLabel(m) {
  if (!isNum(m)) return null;
  if (m < 0.3) return { text: 'MAR TRANQUILO', level: LEVEL.GOOD, hint: 'Casi sin olas (mar rizada o marejadilla).' };
  if (m < 0.6) return { text: 'OLEAJE SUAVE', level: LEVEL.GOOD, hint: 'Olas pequeñas (marejadilla).' };
  if (m < 1.25) return { text: 'MAREJADA', level: LEVEL.FAIR, hint: 'Olas que pueden revolcar en la orilla.' };
  if (m < 2.5) return { text: 'FUERTE MAREJADA', level: LEVEL.POOR, hint: 'Olas grandes y rompientes fuertes.' };
  if (m < 4) return { text: 'MAR GRUESA', level: LEVEL.POOR, hint: 'Oleaje peligroso cerca de la costa.' };
  return { text: 'MAR MUY GRUESA', level: LEVEL.POOR, hint: 'Temporal marítimo.' };
}

// Escala de tamaño para surf (una ola de 1,5 m es buena para surfear aunque sea mala para bañarse).
export function surfSizeLabel(m) {
  if (!isNum(m)) return null;
  if (m < 0.4) return { text: 'CASI PLANO', level: LEVEL.POOR, hint: 'Poca ola para surfear.' };
  if (m < 0.8) return { text: 'OLAS PEQUEÑAS', level: LEVEL.FAIR, hint: 'Iniciación o longboard.' };
  if (m < 1.8) return { text: 'BUEN TAMAÑO', level: LEVEL.GOOD, hint: 'Bien para nivel medio.' };
  if (m < 3) return { text: 'OLAS GRANDES', level: LEVEL.FAIR, hint: 'Solo con experiencia.' };
  return { text: 'OLAS MUY GRANDES', level: LEVEL.POOR, hint: 'Solo surfistas expertos.' };
}

export function waterLabel(c) {
  if (!isNum(c)) return null;
  if (c < 16) return { text: 'AGUA FRÍA', level: LEVEL.POOR, hint: 'Se nota mucho al entrar.' };
  if (c < 20) return { text: 'AGUA FRESCA', level: LEVEL.FAIR, hint: 'Refrescante; cuesta un poco entrar.' };
  if (c < 23) return { text: 'AGUA AGRADABLE', level: LEVEL.GOOD, hint: 'Buena para la mayoría.' };
  if (c < 26) return { text: 'AGUA TEMPLADA', level: LEVEL.GOOD, hint: 'Muy agradable para el baño.' };
  return { text: 'AGUA CÁLIDA', level: LEVEL.GOOD, hint: 'Agua caliente.' };
}

export function airLabel(c) {
  if (!isNum(c)) return null;
  if (c < 15) return { text: 'FRÍO', level: LEVEL.POOR, hint: 'Poco tiempo de playa.' };
  if (c < 21) return { text: 'FRESCO', level: LEVEL.FAIR, hint: 'Lleva algo de abrigo.' };
  if (c < 30) return { text: 'AGRADABLE', level: LEVEL.GOOD, hint: 'Buena temperatura.' };
  if (c < 35) return { text: 'CALOR', level: LEVEL.FAIR, hint: 'Busca sombra e hidrátate.' };
  return { text: 'CALOR INTENSO', level: LEVEL.POOR, hint: 'Evita las horas centrales al sol.' };
}

export function rainLabel(p) {
  if (!isNum(p)) return null;
  if (p < 20) return { text: 'SIN LLUVIA PREVISTA', level: LEVEL.GOOD, hint: 'Probabilidad baja.' };
  if (p < 50) return { text: 'POSIBLE LLUVIA', level: LEVEL.FAIR, hint: 'Algún chubasco posible.' };
  return { text: 'LLUVIA PROBABLE', level: LEVEL.POOR, hint: 'Lleva paraguas o cambia de plan.' };
}

export function periodLabel(s) {
  if (!isNum(s)) return null;
  if (s < 7) return { text: 'MAR DE VIENTO', level: LEVEL.FAIR, hint: 'Olas cortas y desordenadas.' };
  if (s < 10) return { text: 'PERIODO MEDIO', level: LEVEL.GOOD, hint: 'Olas algo ordenadas.' };
  return { text: 'MAR DE FONDO', level: LEVEL.GOOD, hint: 'Olas ordenadas y con más fuerza.' };
}

export function currentLabel(kmh) {
  if (!isNum(kmh)) return null;
  if (kmh < 0.8) return { text: 'CORRIENTE DÉBIL', level: LEVEL.GOOD, hint: 'Apenas desplaza.' };
  if (kmh < 1.8) return { text: 'CORRIENTE MODERADA', level: LEVEL.FAIR, hint: 'Se nota al nadar o al fondear.' };
  return { text: 'CORRIENTE FUERTE', level: LEVEL.POOR, hint: 'Dificulta nadar y bucear.' };
}

const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
const DIR_NAMES = { N: 'norte', NE: 'nordeste', E: 'este', SE: 'sudeste', S: 'sur', SO: 'suroeste', O: 'oeste', NO: 'noroeste' };
export function dirShort(deg) { return isNum(deg) ? DIRS[Math.round((((deg % 360) + 360) % 360) / 45) % 8] : null; }
export function dirName(deg) { const d = dirShort(deg); return d ? DIR_NAMES[d] : null; }

// Viento respecto a la orientación de la playa (grados hacia los que mira la playa, opcional).
// Dirección meteorológica = de dónde viene el viento.
export function windRelative(windFrom, facing) {
  if (!isNum(windFrom) || !isNum(facing)) return null;
  // diff = ángulo entre el origen del viento y la dirección a la que mira la playa (0..180).
  // ≈0 → el viento llega desde el mar (onshore); ≈180 → llega desde tierra (terral/offshore).
  const diff = Math.abs((((windFrom - facing) % 360) + 540) % 360 - 180);
  if (diff < 60) return 'onshore';
  if (diff > 120) return 'offshore';
  return 'cross';
}

const worst = (levels) => levels.includes(LEVEL.POOR) ? LEVEL.POOR : levels.includes(LEVEL.FAIR) ? LEVEL.FAIR : LEVEL.GOOD;

// ---- Avisos de AEMET: periodo de validez y fenómeno ----
// Las descripciones del RSS dicen p. ej. «Aviso de costeros de nivel naranja de 06:00 18-12-2026 CET (UTC+1) a 23:59 18-12-2026 CET (UTC+1).»
const WTIME = /(\d{1,2}):(\d{2})\s+(\d{1,2})-(\d{1,2})-(\d{4})(?:\s+[A-Z]{2,5})?(?:\s*\(UTC\s*([+-]\d{1,2})(?::?(\d{2}))?\))?/g;
export function warningInfo(w) {
  const text = `${w.description || ''}`;
  const times = [...text.matchAll(WTIME)].map((m) => Date.UTC(+m[5], +m[4] - 1, +m[3], +m[1], +m[2]) - ((m[6] !== undefined ? +m[6] : 1) * 60 + (m[7] ? Math.sign(+m[6] || 1) * +m[7] : 0)) * 60000);
  const phen = w.phenomenon
    || (`${w.title || ''}`.match(/aviso de (.+?) de nivel/i) || [])[1]
    || (`${w.description || ''}`.match(/aviso de (.+?) de nivel/i) || [])[1]
    || (/^aviso\.\s*nivel\s+\w+\.\s*([^.]+)\./i.exec(w.title || '') || [])[1] || null;
  return { ...w, phenomenon: phen ? phen.trim().toLowerCase() : null, from: w.from ?? times[0] ?? null, to: w.to ?? times[1] ?? null };
}
// Estado de un aviso en un momento: «activo», «previsto» (empieza más tarde) o «caducado». Sin horas: se trata como activo.
export function warningState(w, nowMs = Date.now()) {
  if (isNum(w.to) && w.to < nowMs) return 'caducado';
  if (isNum(w.from) && w.from > nowMs) return 'previsto';
  return 'activo';
}

function warningOverride(warnings) {
  // Solo cuentan los avisos en vigor ahora: un aviso para pasado mañana no cambia la valoración de hoy
  const active = (warnings || []).filter((w) => w.level && w.level !== 'verde' && warningState(w) === 'activo');
  if (!active.length) return null;
  const top = active.some((w) => w.level === 'rojo') ? 'rojo' : active.some((w) => w.level === 'naranja') ? 'naranja' : 'amarillo';
  return {
    level: top === 'amarillo' ? LEVEL.FAIR : LEVEL.POOR,
    title: top === 'amarillo' ? 'Hay avisos oficiales en la zona' : `Aviso ${top} en la zona`,
    reason: 'Los avisos oficiales de AEMET tienen prioridad sobre esta valoración.',
  };
}

// Devuelve { level, title, reasons[], note }
export function assess(mode, now, warnings = [], place = {}) {
  if (!now) return { level: LEVEL.NONE, title: 'Datos temporalmente no disponibles', reasons: [], note: '' };
  const w = now;
  const r = [];
  const lv = [];
  const add = (label, text) => { if (label) { lv.push(label.level); if (label.level !== LEVEL.GOOD) r.push(text || label.hint); } };
  let title, note;

  if (mode === 'playa') {
    add(seaLabel(w.waveHeight), isNum(w.waveHeight) && w.waveHeight >= 0.6 ? `Olas de ${fmt(w.waveHeight, 1)} m: cuidado en la orilla.` : null);
    add(windLabel(w.wind), isNum(w.wind) && w.wind >= 20 ? `Viento de ${Math.round(w.wind)} km/h: puede ser molesto.` : null);
    add(rainLabel(w.precipProb));
    add(airLabel(w.airTemp));
    if (isNum(w.sst) && w.sst < 18) { lv.push(LEVEL.FAIR); r.push(`Agua a ${fmt(w.sst, 0)} °C: fría para muchos bañistas.`); }
    const l = worst(lv);
    title = { good: 'Parece un buen día de playa', fair: 'Día de playa con algún inconveniente', poor: 'Condiciones poco agradables para la playa' }[l];
    note = 'Respeta siempre la bandera y a los socorristas. MARCHECK no garantiza que sea seguro bañarse.';
    return finish(l, title, r, note, warnings, lv.length);
  }

  if (mode === 'surf') {
    const h = w.waveHeight, p = w.wavePeriod;
    let l = LEVEL.FAIR;
    if (!isNum(h)) return finish(LEVEL.NONE, 'Sin datos de oleaje', [], '', warnings, 0);
    if (h < 0.4) { l = LEVEL.POOR; title = 'Casi plano: poco surf'; }
    else if (h < 0.8) { l = LEVEL.FAIR; title = 'Olas pequeñas: iniciación o longboard'; }
    else if (h < 1.8) { l = LEVEL.GOOD; title = 'Buen tamaño para nivel medio'; }
    else if (h < 3) { l = LEVEL.FAIR; title = 'Olas grandes: solo con experiencia'; r.push('Tamaño exigente: no apto para iniciación.'); }
    else { l = LEVEL.POOR; title = 'Olas muy grandes: solo expertos'; r.push('Tamaño peligroso para la mayoría.'); }
    if (isNum(p)) r.push(p >= 10 ? `Periodo de ${Math.round(p)} s: mar de fondo, olas con fuerza.` : p < 7 ? `Periodo de ${Math.round(p)} s: olas cortas y desordenadas.` : `Periodo de ${Math.round(p)} s: olas algo ordenadas.`);
    const rel = windRelative(w.windDir, place.facing);
    if (isNum(w.wind)) {
      if (rel === 'offshore' && w.wind < 30) r.push('Viento terral: suele ordenar las olas.');
      else if (w.wind >= 25 && rel !== 'offshore') { r.push(`Viento de ${Math.round(w.wind)} km/h: puede estropear las olas.`); if (l === LEVEL.GOOD) l = LEVEL.FAIR; }
      else if (w.wind < 12) r.push('Poco viento: buena superficie del agua.');
    }
    note = 'Orientación basada en previsiones de modelo. La calidad real depende del fondo, la marea y el pico concreto.';
    return finish(l, title, r, note, warnings, 1);
  }

  if (mode === 'pesca') {
    add(windLabel(w.wind), isNum(w.wind) && w.wind >= 20 ? `Viento de ${Math.round(w.wind)} km/h: dificulta el lance y la navegación.` : null);
    add(seaLabel(w.waveHeight), isNum(w.waveHeight) && w.waveHeight >= 0.6 ? `Olas de ${fmt(w.waveHeight, 1)} m: precaución en rocas y espigones.` : null);
    add(currentLabel(w.curVel));
    add(rainLabel(w.precipProb));
    const l = worst(lv);
    title = { good: 'Condiciones tranquilas para pescar', fair: 'Se puede pescar con precaución', poor: 'Condiciones difíciles para pescar' }[l];
    const boatBad = (isNum(w.waveHeight) && w.waveHeight >= 1.25) || (isNum(w.wind) && w.wind >= 30) || (isNum(w.gust) && w.gust >= 50);
    r.push(boatBad ? 'Embarcación pequeña: desaconsejable salir con estas previsiones.' : 'Embarcación: revisa la predicción marítima oficial antes de salir.');
    note = 'Consulta la predicción marítima de AEMET y la normativa de pesca recreativa de tu comunidad.';
    return finish(l, title, r, note, warnings, lv.length);
  }

  if (mode === 'buceo') {
    add(seaLabel(w.waveHeight), isNum(w.waveHeight) && w.waveHeight >= 0.6 ? `Olas de ${fmt(w.waveHeight, 1)} m: entradas y salidas desde costa complicadas.` : null);
    add(currentLabel(w.curVel), isNum(w.curVel) && w.curVel >= 0.8 ? `Corriente de ${fmt(w.curVel, 1)} km/h en superficie: planifica la inmersión a favor de corriente.` : null);
    add(windLabel(w.wind), isNum(w.wind) && w.wind >= 20 ? `Viento de ${Math.round(w.wind)} km/h: superficie picada.` : null);
    const l = worst(lv);
    title = { good: 'Condiciones de superficie tranquilas', fair: 'Inmersión posible con precaución', poor: 'Condiciones difíciles para bucear' }[l];
    r.push('Visibilidad submarina: sin datos fiables en esta versión.');
    if (isNum(w.sst)) r.push(`Agua a ${fmt(w.sst, 0)} °C: ${wetsuit(w.sst)}.`);
    note = 'Bucea siempre acompañado, dentro de tu nivel y siguiendo a tu centro o guía. Esta valoración no sustituye la planificación de la inmersión.';
    return finish(l, title, r, note, warnings, lv.length);
  }
  return { level: LEVEL.NONE, title: '', reasons: [], note: '' };
}

function finish(level, title, reasons, note, warnings, n) {
  if (!n) return { level: LEVEL.NONE, title: 'Datos temporalmente no disponibles', reasons: [], note };
  const o = warningOverride(warnings);
  if (o) return { level: o.level === LEVEL.POOR || level === LEVEL.POOR ? LEVEL.POOR : LEVEL.FAIR, title: o.title, reasons: [o.reason, `Sin contar los avisos: ${title.charAt(0).toLowerCase()}${title.slice(1)}.`, ...reasons], note, warned: true };
  return { level, title, reasons, note };
}

export function wetsuit(c) {
  if (c < 16) return 'traje semiseco o húmedo de 7 mm';
  if (c < 20) return 'traje de 5 a 7 mm';
  if (c < 24) return 'traje de 3 a 5 mm';
  return 'traje fino de 3 mm o licra';
}

export function fmt(v, d = 1) {
  if (!isNum(v)) return '—';
  return v.toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d });
}

// Mareas a partir de la serie de nivel del mar (modelo). Devuelve rango y próximos extremos.
export function tides(hours, nowT) {
  const pts = (hours || []).filter((h) => isNum(h.seaLevel));
  if (pts.length < 6) return null;
  const day = pts.filter((h) => h.t >= nowT - 3600 && h.t <= nowT + 86400);
  const vals = day.map((h) => h.seaLevel);
  const range = Math.max(...vals) - Math.min(...vals);
  const ext = [];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1].seaLevel, b = pts[i].seaLevel, c = pts[i + 1].seaLevel;
    if (pts[i].t < nowT) continue;
    if (b > a && b >= c) ext.push({ type: 'Pleamar', t: pts[i].t, h: b });
    else if (b < a && b <= c) ext.push({ type: 'Bajamar', t: pts[i].t, h: b });
  }
  return { range, relevant: range >= 0.4, next: ext.slice(0, 4) };
}

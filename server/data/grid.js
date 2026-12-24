// MARCHECK — malla costera precalculada y actualización programada.
// Los 5.025 lugares del catálogo caen en ~530 celdas de 0,1° (~11 km). El servidor mantiene al día esas celdas
// (y los 85 puntos de consulta de los lugares destacados) por su cuenta, SOLO a las horas programadas (00:00 y 12:00).
// Así, abrir cualquier playa del catálogo NO genera consultas a los proveedores: se sirve de la caché compartida.
// Solo los puntos libres (coordenadas, resultados en vivo de OpenStreetMap) se piden al momento, con límites por usuario.
import { Gateway } from './gateway.js';
import { RINGS, ringPoints, POINT_GRID_DEG, MARINE_MAX_KM } from '../../public/datacore.js';
import { distKm } from '../../public/search.js';
import { tzForMuni } from './providers/aemet.js';

export const cellOf = (lat, lon, g = POINT_GRID_DEG) => ({ lat: +(Math.round(lat / g) * g).toFixed(3), lon: +(Math.round(lon / g) * g).toFixed(3) });

export class CoastGrid {
  constructor({ gateway, featured, places, log = console.log, ttlMin, dynamic = { maxCells: 2000, perIpPerDay: 60, perDay: 3000 } }) {
    Object.assign(this, { gw: gateway, log, ttlMin, dynamic });
    // Puntos fijos: destacados (su punto en el agua) + una celda por zona del catálogo
    const pts = new Map();
    for (const f of featured) {
      const p = { lat: f.qLat ?? f.lat, lon: f.qLon ?? f.lon, muniCode: f.muniCode, tz: f.tz || tzForMuni(f.muniCode), featured: true, label: f.name };
      pts.set(Gateway.key('x', p), p);
    }
    const byCell = new Map();
    for (const pl of places) {
      if (pl.featured) continue;
      const c = cellOf(pl.lat, pl.lon); const k = Gateway.key('x', c);
      if (!byCell.has(k)) byCell.set(k, { ...c, munis: new Map() });
      if (pl.muniCode) byCell.get(k).munis.set(pl.muniCode, (byCell.get(k).munis.get(pl.muniCode) || 0) + 1);
    }
    for (const [k, c] of byCell) {
      if (pts.has(k)) continue;
      const muniCode = [...c.munis.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      pts.set(k, { lat: c.lat, lon: c.lon, muniCode, tz: tzForMuni(muniCode), featured: false });
    }
    this.fixed = [...pts.values()];
    this.fixedKeys = new Set(this.fixed.map((p) => Gateway.key('x', p)));
    this.dyn = new Map(); // celdas dinámicas: clave → { point, lastReadAt }
    this.ipDay = new Map(); this.dynDay = { day: '', n: 0 };
  }

  pointForPlace(pl) {
    if (pl.featured) return { lat: pl.qLat ?? pl.lat, lon: pl.qLon ?? pl.lon, muniCode: pl.muniCode, tz: pl.tz || tzForMuni(pl.muniCode) };
    const c = cellOf(pl.lat, pl.lon);
    return this.fixed.find((p) => p.lat === c.lat && p.lon === c.lon) || { ...c, muniCode: pl.muniCode, tz: tzForMuni(pl.muniCode) };
  }

  // Datos de mar: si el punto cae en tierra (el modelo no tiene datos), se busca una vez el punto de mar más cercano
  // dentro de MARINE_MAX_KM y se recuerda.
  async marine(p, opts) {
    const k = Gateway.key('marine', p);
    const sea = this.gw.meta.seaPoint[k];
    const target = sea ? { ...p, lat: sea.lat, lon: sea.lon } : p;
    const e = await this.gw.get('marine', target, opts);
    // Copernicus y NOAA ya buscan la celda de mar más cercana: no hace falta buscar en anillos (más lecturas)
    if (sea || !e || e.missing || e.hasData || e.searchedSea || opts?.fetch === false) return e;
    for (const ring of RINGS.slice(1, 2)) { // solo el primer anillo (~10 km): más lejos el dato ya no representa la playa
      const cands = ringPoints(ring, p);
      const res = await Promise.all(cands.map((c) => this.gw.get('marine', { ...c }, opts)));
      const ok = res.map((r, i) => ({ r, c: cands[i] })).filter((x) => x.r?.hasData && !x.r.missing)
        .map((x) => ({ ...x, d: distKm(p.lat, p.lon, x.r.gridLat ?? x.c.lat, x.r.gridLon ?? x.c.lon) })).filter((x) => x.d <= MARINE_MAX_KM).sort((a, b) => a.d - b.d);
      if (ok.length) { this.gw.meta.seaPoint[k] = { lat: ok[0].c.lat, lon: ok[0].c.lon }; return ok[0].r; }
    }
    return e;
  }

  // Consulta de un punto libre: límites por usuario y globales para que nadie pueda agotar los cupos.
  allowDynamic(p, ip) {
    const k = Gateway.key('x', cellOf(p.lat, p.lon));
    if (this.fixedKeys.has(k)) return { ok: true };
    if (this.dyn.has(k)) { this.dyn.get(k).lastReadAt = Date.now(); return { ok: true }; }
    const day = new Date().toISOString().slice(0, 10);
    if (this.dynDay.day !== day) { this.dynDay = { day, n: 0 }; this.ipDay.clear(); }
    const n = this.ipDay.get(ip) || 0;
    if (n >= this.dynamic.perIpPerDay) return { ok: false, reason: 'Has consultado muchas zonas nuevas hoy. Puedes seguir consultando las playas del catálogo sin límite.' };
    if (this.dynDay.n >= this.dynamic.perDay) return { ok: false, reason: 'Se ha alcanzado el máximo diario de zonas nuevas fuera del catálogo. Las playas del catálogo siguen disponibles.' };
    this.ipDay.set(ip, n + 1); this.dynDay.n++;
    this.dyn.set(k, { point: cellOf(p.lat, p.lon), lastReadAt: Date.now() });
    if (this.dyn.size > this.dynamic.maxCells) this.dyn.delete(this.dyn.keys().next().value);
    return { ok: true };
  }

  // ---------- actualización programada: SOLO a las horas fijadas (00:00 y 12:00 por defecto) ----------
  // Cada minuto se comprueba si alguna ubicación tiene datos anteriores a la última hora programada. Si las hay
  // (justo después de las 00:00/12:00, al arrancar sin caché o tras un fallo), se renuevan TODAS de una vez.
  // Si un proveedor falla, se conserva la última copia válida y se reintenta con esperas crecientes (10, 20, 40,
  // 80 y 120 min) hasta conseguirlo o hasta la siguiente hora programada. Fuera de eso, no se consulta nada.
  start(tickMs = 60000) {
    const tick = () => this.tick().catch((e) => this.log('Error en la actualización programada: ' + e.message));
    setTimeout(tick, 1500);
    this.timer = setInterval(tick, tickMs); this.timer.unref?.();
  }

  // Ubicaciones a mantener: las fijas (catálogo) y las zonas nuevas consultadas en las últimas 24 h
  pointsFor(kind) {
    const now = this.now();
    const dyn = [...this.dyn.values()].filter((d) => now - d.lastReadAt < 24 * 3600e3).map((d) => d.point);
    const all = [...this.fixed, ...dyn];
    if (kind === 'extra') return all.filter((p) => /^\d{5}$/.test(p.muniCode || '')); // AEMET: por municipio
    if (kind === 'marine') return all.map((p) => { const sp = this.gw.meta.seaPoint[Gateway.key('marine', p)]; return sp ? { ...p, ...sp } : p; });
    return all;
  }

  now() { return this.gw.now(); }

  async tick() {
    const sched = this.gw.schedule;
    if (!sched) return;
    this.running ||= {}; this.attempt ||= {}; this.runs ||= [];
    const now = this.now(), slot = sched.lastSlot(now);
    await Promise.all(Object.keys(this.gw.chains).filter((k) => this.gw.chains[k].length).map(async (kind) => {
      if (this.running[kind]) return;
      const pts = this.pointsFor(kind);
      // AEMET da la predicción por municipio: se pide UNA vez por municipio y se comparte con sus zonas
      const groups = new Map();
      if (kind === 'extra') for (const p of pts) { if (!groups.has(p.muniCode)) groups.set(p.muniCode, []); groups.get(p.muniCode).push(p); }
      const reps = kind === 'extra' ? [...groups.values()].map((g) => g[0]) : pts;
      const isDue = (p) => { const e = this.gw.store.get(Gateway.key(kind, p)); return !e || e.fetchedAt < slot; };
      const due = reps.filter(isDue);
      if (!due.length) return;
      const a = this.attempt[kind];
      if (!a || a.slot !== slot) this.attempt[kind] = { slot, n: 0, at: 0 };
      const st = this.attempt[kind];
      const backoff = st.n === 0 ? 0 : Math.min(120, 10 * 2 ** (st.n - 1)) * 60000;
      if (now - st.at < backoff) return;
      st.n++; st.at = now;
      this.running[kind] = true;
      const t0 = Date.now();
      try {
        await this.gw.refreshMany(kind, due);
        // una sola copia por municipio en memoria; las zonas la encuentran por su código de municipio
        if (kind === 'extra') for (const rep of due) this.gw.meta.muniRep[rep.muniCode] = Gateway.key(kind, rep);
        const left = due.filter(isDue).length;
        const run = { kind, slot: new Date(slot).toISOString(), slotLabel: sched.label(slot), attempt: st.n, points: due.length, ok: due.length - left, failed: left, seconds: Math.round((Date.now() - t0) / 1000), at: new Date().toISOString() };
        this.runs.unshift(run); this.runs.length = Math.min(this.runs.length, 12);
        this.log(`Actualización programada ${run.slotLabel} (${kind}, intento ${st.n}): ${run.ok}/${run.points} ubicaciones en ${run.seconds} s${left ? ` · ${left} sin renovar: se conserva su última copia y se reintentará` : ''}.`);
        this.gw.persist();
      } finally { this.running[kind] = false; }
    }));
  }

}

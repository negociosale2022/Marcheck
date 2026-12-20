// MARCHECK — malla costera precalculada y actualización programada.
// Los 5.025 lugares del catálogo caen en ~530 celdas de 0,1° (~11 km). El servidor mantiene al día esas celdas
// (y los 85 puntos de consulta de los lugares destacados) por su cuenta, repartiendo las peticiones en el tiempo.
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
    if (this.fixedKeys.has(k) || this.dyn.has(k)) return { ok: true };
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

  // ---------- actualización programada, repartida en el tiempo ----------
  start(tickMs = 30000) {
    const tick = () => this.tick().catch((e) => this.log('Error en la actualización programada: ' + e.message));
    setTimeout(tick, 1000);
    this.timer = setInterval(tick, tickMs); this.timer.unref?.();
    this.tickMs = tickMs;
  }
  // Cada tipo de dato avanza por su cuenta (el oleaje no espera al tiempo) y nunca se solapan dos rondas del mismo tipo.
  async tick() {
    this.running ||= {};
    await Promise.all(['weather', 'marine'].map(async (kind) => {
      if (this.running[kind]) return;
      this.running[kind] = true;
      try { await this.tickKind(kind); } finally { this.running[kind] = false; }
    }));
  }
  async tickKind(kind) {
    const now = Date.now();
    const ttl = this.ttlMin[kind] * 60000;
    // Cuántas ubicaciones refrescar en esta vuelta para completar la ronda en ~80 % del tiempo de validez
    const perTick = Math.max(5, Math.ceil(this.fixed.length / Math.max(1, (ttl * 0.8) / (this.tickMs || 30000))));
    const keyOf = (p) => { const sp = kind === 'marine' && this.gw.meta.seaPoint[Gateway.key('marine', p)]; return Gateway.key(kind, sp ? { ...p, ...sp } : p); };
    const due = this.fixed.map((p) => {
      const e = this.gw.store.get(keyOf(p));
      return { p, e, prio: !e ? 0 : p.featured ? 1 : 2, at: e ? e.softExpiry : 0 };
    }).filter((x) => !x.e || x.e.softExpiry - now < ttl * 0.1).sort((a, b) => a.prio - b.prio || a.at - b.at);
    // Mar: todo lo pendiente en una sola lectura (Copernicus lee mapas enteros: el coste no depende de los puntos).
    // Tiempo: repartido en el tiempo (MET Norway se consulta punto a punto).
    const batch = (kind === 'marine' ? due : due.slice(0, due.some((x) => !x.e) ? Math.max(perTick, 150) : perTick)).map((x) => x.p);
    if (!batch.length) return;
    if (kind === 'marine') await Promise.allSettled(batch.map((p) => this.marine(p, { waitMs: 120000, internal: true })));
    else await this.gw.refreshMany(kind, batch);
  }
}

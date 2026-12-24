// MARCHECK — pasarela de datos meteorológicos y marinos. TODAS las consultas a proveedores pasan por aquí.
//
//  · Caché compartida entre todos los usuarios (memoria + disco). Cada ubicación se guarda con la hora en que se obtuvo.
//  · Una sola petición en curso por ubicación: si 500 personas abren la misma playa, el proveedor recibe UNA consulta.
//  · Agrupación: las ubicaciones pedidas a la vez se envían juntas al proveedor que admite lotes (Copernicus: hasta 200 por proceso).
//  · Cadena de proveedores por tipo de dato: si uno falla, está en pausa (circuit breaker) o sin cupo, se usa el siguiente.
//  · Si ninguno responde, se devuelve la última copia guardada con su antigüedad. Nunca se inventa ni se rejuvenece un dato.
import fs from 'node:fs';
import path from 'node:path';
import { CircuitBreaker, RateGate, withRetries, ProviderError } from './resilience.js';

// Motivo breve y comprensible para mostrar al usuario (el detalle técnico completo queda en /api/status y en los logs)
export function shortReason(e) {
  switch (e?.kind) {
    case 'rate-limit': return `límite de peticiones alcanzado (${e.status || 429})`;
    case 'quota': return 'cupo del plan agotado';
    case 'server': return `error del servicio (${e.status})`;
    case 'timeout': return 'no responde';
    case 'network': return 'sin conexión';
    case 'open': return 'en pausa tras fallos recientes';
    case 'client': return `petición rechazada${e.status ? ` (${e.status})` : ''}`;
    case 'parse': return 'respuesta no válida';
    default: return 'error';
  }
}
const WINDOW_PAST_S = 26 * 3600, WINDOW_FUTURE_S = 76 * 3600; // 2 actualizaciones al día: +49 h visibles aunque falle una ronda

export class Gateway {
  // schedule: horario de actualización (server/data/schedule.js). Con él, las entradas valen hasta la próxima hora
  // programada y NUNCA se refrescan al leerlas: solo el planificador (grid.js) las renueva a esas horas.
  constructor({ providers, chains, ttlMin = { marine: 360, weather: 60 }, dataDir, log = console.log, persistEveryMs = 120000, now = () => Date.now(), schedule = null }) {
    this.now = now; this.log = log; this.schedule = schedule;
    this.ttlMs = Object.fromEntries(Object.keys(chains).map((k) => [k, (ttlMin[k] ?? 60) * 60000]));
    this.providers = new Map();
    for (const p of providers) {
      p.breaker = new CircuitBreaker(p.id, { baseCooldownMs: 60000, now });
      p.gate = new RateGate(p.rate?.perSecond ?? 5, p.rate?.concurrency ?? 2);
      p.stats = { requests: 0, units: 0, ok: 0, errors: 0, byError: {}, lastOkAt: null, lastLatencyMs: null };
      this.providers.set(p.id, p);
    }
    this.chains = Object.fromEntries(Object.entries(chains).map(([k, ids]) => [k, ids.filter((id) => this.providers.has(id))]));
    this.store = new Map(); // clave → entrada
    this.inflight = new Map(); // clave → promesa
    this.pending = Object.fromEntries(Object.keys(this.chains).map((k) => [k, new Map()])); // lote en formación
    this.recentFail = new Map(); // clave → { at, error } (evita repetir en bucle consultas que acaban de fallar)
    this.stats = { hits: 0, staleServed: 0, misses: 0, coalesced: 0, batches: 0, upstreamCalls: 0 };
    this.file = dataDir ? path.join(dataDir, 'store.json') : null;
    this.meta = { seaPoint: {}, muniRep: {} }; // punto de mar de cada ubicación costera; municipio → entrada de AEMET
    this.load();
    if (this.file && persistEveryMs) this.persistTimer = setInterval(() => this.persist(), persistEveryMs).unref();
    this.lastBreakerState = {};
  }

  static key(kind, p) { return `${kind}:${p.lat.toFixed(3)},${p.lon.toFixed(3)}`; }

  // ---------- lectura ----------
  peek(kind, p) { return this.store.get(Gateway.key(kind, p)) || null; }
  isFresh(e) { return !!e && this.now() < e.softExpiry; }

  // Devuelve la entrada más reciente disponible. Si falta o está caducada y fetch=true, la pide (una sola vez para todos).
  // wait: cuánto esperar como máximo si no hay ninguna copia. Con copia caducada, se devuelve al instante y se refresca detrás.
  async get(kind, p, { fetch = true, waitMs = 15000, internal = false } = {}) {
    const st = internal ? {} : this.stats;
    const key = Gateway.key(kind, p);
    const e = this.store.get(key);
    if (this.isFresh(e)) { st.hits = (st.hits || 0) + 1; e.lastReadAt = this.now(); return e; }
    if (!fetch) return e || null;
    const rf = this.recentFail.get(key);
    const coolingDown = rf && this.now() - rf.at < 60000;
    if (e) {
      st.staleServed = (st.staleServed || 0) + 1; e.lastReadAt = this.now();
      // Con horario fijo, una copia nunca se renueva al leerla: se sirve con su antigüedad hasta la próxima actualización
      if (!coolingDown && !this.schedule) this.fetch(kind, p, { background: true }).catch(() => {});
      return e;
    }
    if (coolingDown) return { missing: true, error: rf.error };
    st.misses = (st.misses || 0) + 1;
    try {
      return await Promise.race([this.fetch(kind, p, { background: internal }), new Promise((r) => setTimeout(() => r(null), waitMs))])
        || this.store.get(key) || { missing: true, error: 'el proveedor está tardando en responder; inténtalo de nuevo en unos segundos' };
    } catch (err) { return { missing: true, error: err.message }; }
  }

  // ---------- petición (una por ubicación) ----------
  fetch(kind, p, { background = false } = {}) {
    const key = Gateway.key(kind, p);
    if (this.inflight.has(key)) {
      this.stats.coalesced++;
      if (!background) { const it = this.pending[kind].get(key); if (it) it.background = false; } // un usuario espera: sube de prioridad
      return this.inflight.get(key);
    }
    const prom = new Promise((resolve, reject) => {
      const q = this.pending[kind];
      if (q.has(key)) q.get(key).waiters.push({ resolve, reject });
      else q.set(key, { point: p, key, background, waiters: [{ resolve, reject }] });
      if (!this.flushTimer?.[kind]) {
        this.flushTimer = this.flushTimer || {};
        this.flushTimer[kind] = setTimeout(() => { this.flushTimer[kind] = null; this.flush(kind); }, 25);
      }
    }).finally(() => this.inflight.delete(key));
    this.inflight.set(key, prom);
    return prom;
  }

  // Refresco programado de muchas ubicaciones (sin esperar resultados individuales)
  async refreshMany(kind, points) {
    const todo = points.filter((p) => !this.inflight.has(Gateway.key(kind, p)));
    await Promise.allSettled(todo.map((p) => this.fetch(kind, p, { background: true })));
  }

  async flush(kind) {
    const q = this.pending[kind];
    if (!q.size) return;
    const items = [...q.values()]; q.clear();
    this.stats.batches++;
    const { failed, errors } = await this.resolveChain(kind, items.map((i) => ({ ...i.point, _key: i.key, _bg: i.background })));
    const failedKeys = new Set(failed.map((p) => p._key));
    const summary = errors.length ? [...new Set(errors)].join(' · ') : 'ningún proveedor tiene datos para este punto';
    for (const it of items) {
      if (failedKeys.has(it.key)) {
        this.recentFail.set(it.key, { at: this.now(), error: summary });
        const old = this.store.get(it.key);
        if (old) { old.lastError = summary; old.lastErrorAt = this.now(); if (!this.schedule) old.softExpiry = this.now() + 5 * 60000; } // se conserva la última copia válida
        it.waiters.forEach((w) => (old ? w.resolve(old) : w.reject(new Error(summary))));
      } else {
        this.recentFail.delete(it.key);
        it.waiters.forEach((w) => w.resolve(this.store.get(it.key)));
      }
    }
    if (this.recentFail.size > 5000) for (const [k, v] of this.recentFail) if (this.now() - v.at > 600000) this.recentFail.delete(k);
  }

  async resolveChain(kind, points) {
    let remaining = points; const errors = [];
    for (const id of this.chains[kind]) {
      if (!remaining.length) break;
      const prov = this.providers.get(id);
      const cand = remaining.filter((p) => prov.supports(kind, p));
      if (!cand.length) continue;
      const unresolved = remaining.filter((p) => !cand.includes(p));
      // Lotes separados: primero lo que espera un usuario, después las actualizaciones programadas
      const chunks = [];
      for (const group of [cand.filter((p) => !p._bg), cand.filter((p) => p._bg)]) for (let i = 0; i < group.length; i += prov.batchMax) chunks.push(group.slice(i, i + prov.batchMax));
      await Promise.all(chunks.map(async (chunk) => {
        const bg = chunk.every((p) => p._bg);
        if (!prov.breaker.canRequest()) { unresolved.push(...chunk); errors.push(`${prov.label}: en pausa tras fallos recientes`); return; }
        // Los proveedores alternativos con cupo pequeño se reservan sobre todo para usuarios que esperan
        const cost = prov.cost(kind, chunk);
        const bgBlocked = bg && prov.backgroundShare === 0; // proveedor reservado a usuarios que esperan
        const reserve = bg && prov.backgroundShare != null && Number.isFinite(prov.budget.limits.day) ? prov.budget.limits.day * (1 - prov.backgroundShare) : 0;
        if (bgBlocked || (reserve && prov.budget.remainingIn('day') - cost < reserve) || !prov.budget.take(cost)) {
          if (prov.breaker.state === 'half-open') prov.breaker.probing = false;
          unresolved.push(...chunk);
          errors.push(`${prov.label}: cupo diario reservado agotado`); prov.stats.byError.budget = (prov.stats.byError.budget || 0) + 1;
          return;
        }
        const t0 = this.now();
        try {
          prov.stats.requests++; prov.stats.units += cost; this.stats.upstreamCalls++;
          const res = await prov.gate.run(() => withRetries(() => {
            // mientras esperaba turno, el proveedor puede haber entrado en pausa: no se le llama
            if (prov.breaker.state === 'open' && this.now() < prov.breaker.openUntil) throw new ProviderError('open', `en pausa (${prov.breaker.lastError || ''})`);
            return prov.fetch(kind, chunk);
          }, { onRetry: () => { prov.stats.retries = (prov.stats.retries || 0) + 1; } }), !bg);
          prov.breaker.success(); prov.stats.ok++; prov.stats.lastOkAt = this.now(); prov.stats.lastLatencyMs = this.now() - t0;
          chunk.forEach((p, j) => { const r = res[j]; if (r && Array.isArray(r.series)) this.save(kind, p, r, prov); else unresolved.push(p); });
        } catch (e) {
          if (e.kind !== 'open') { prov.breaker.failure(e); prov.stats.errors++; } else prov.stats.requests--, prov.stats.units -= cost, this.stats.upstreamCalls--;
          const k = e instanceof ProviderError ? e.kind : 'other';
          prov.stats.byError[k] = (prov.stats.byError[k] || 0) + 1;
          errors.push(`${prov.label}: ${shortReason(e)}`);
          unresolved.push(...chunk);
        }
        this.logBreaker(prov);
      }));
      remaining = unresolved;
    }
    return { failed: remaining, errors };
  }

  save(kind, p, r, prov) {
    const now = this.now(), nowS = now / 1000;
    const series = r.series.filter((s) => s.t >= nowS - WINDOW_PAST_S && s.t <= nowS + WINDOW_FUTURE_S);
    const hasData = !!r.hasData && series.length > 0;
    const ttl = hasData ? Math.max(this.ttlMs[kind], Math.min(r.ttlHintMs || 0, 6 * 3600000)) : 12 * 3600000; // «sin datos» (tierra): no repetir en 12 h
    const expiry = this.schedule ? this.schedule.nextSlot(now) : now + ttl; // con horario: válida hasta la próxima hora fijada
    const key = p._key || Gateway.key(kind, p);
    this.store.set(key, {
      kind, key, lat: p.lat, lon: p.lon, provider: prov.id, providerLabel: prov.label,
      gridLat: r.gridLat ?? null, gridLon: r.gridLon ?? null, area: r.area || null, maxKm: r.maxKm ?? prov.maxKm ?? null, searchedSea: !!r.searchedSea,
      series, hasData, fetchedAt: now, softExpiry: expiry, lastError: null, lastErrorAt: null,
      lastReadAt: this.store.get(key)?.lastReadAt || null,
    });
  }

  logBreaker(prov) {
    const st = prov.breaker.info().state;
    if (this.lastBreakerState[prov.id] !== st) {
      if (st === 'open') this.log(`Proveedor ${prov.label} EN PAUSA hasta ${new Date(prov.breaker.openUntil).toISOString()}: ${prov.breaker.lastError}`);
      else if (this.lastBreakerState[prov.id]) this.log(`Proveedor ${prov.label} de nuevo disponible (${st}).`);
      this.lastBreakerState[prov.id] = st;
    }
  }

  // ---------- persistencia ----------
  persist() {
    if (!this.file) return;
    try {
      const nowS = this.now() / 1000;
      const entries = [...this.store.values()].filter((e) => e.series.length === 0 || e.series[e.series.length - 1].t > nowS - 3600);
      const budgets = Object.fromEntries([...this.providers.values()].map((p) => [p.id, p.budget.dump()]));
      const tmp = this.file + '.tmp';
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(tmp, JSON.stringify({ v: 2, savedAt: this.now(), entries, budgets, meta: this.meta }));
      fs.renameSync(tmp, this.file);
    } catch (e) { this.log('No se pudo guardar la caché de datos: ' + e.message); }
  }
  load() {
    if (!this.file) return;
    try {
      const s = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (s.v !== 2) return;
      for (const e of s.entries || []) if (this.providers.has(e.provider)) this.store.set(e.key, e); // nunca mezclar datos de otro modo (p. ej. demostración)
      for (const [id, b] of Object.entries(s.budgets || {})) this.providers.get(id)?.budget.restore(b);
      this.meta = { seaPoint: {}, muniRep: {}, ...(s.meta || {}) };
      this.log(`Caché de datos cargada: ${this.store.size} ubicaciones.`);
    } catch { /* primera ejecución */ }
  }

  // ---------- estado ----------
  status() {
    const entries = [...this.store.values()];
    const by = (k) => entries.filter((e) => e.kind === k);
    const age = (list) => { const fresh = list.filter((e) => this.isFresh(e)).length; return { stored: list.length, fresh, stale: list.length - fresh, withData: list.filter((e) => e.hasData).length }; };
    return {
      cache: { ...Object.fromEntries(Object.keys(this.chains).map((k) => [k, age(by(k))])), inflight: this.inflight.size },
      requests: { ...this.stats, dedupRatio: this.stats.hits + this.stats.staleServed + this.stats.misses ? +(1 - this.stats.upstreamCalls / Math.max(1, this.stats.hits + this.stats.staleServed + this.stats.misses + this.stats.coalesced)).toFixed(3) : null },
      chains: this.chains,
      providers: Object.fromEntries([...this.providers.values()].map((p) => [p.id, { label: p.label, kinds: p.kinds, breaker: p.breaker.info(), budget: p.budget.snapshot(), stats: p.stats }])),
    };
  }
}

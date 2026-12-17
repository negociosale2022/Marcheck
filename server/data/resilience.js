// MARCHECK — piezas antifallos comunes a todos los proveedores:
//  · request(): petición HTTP con tiempo límite que clasifica la respuesta (correcta, límite 429, error 5xx, sin respuesta…)
//    y lee la cabecera Retry-After.
//  · CircuitBreaker: si un proveedor falla de forma repetida o pide esperar (429), se deja de llamarle durante un tiempo;
//    después se prueba con una sola petición («semiabierto») antes de volver a usarlo con normalidad.
//  · Budget: cupos por minuto, hora y día de cada proveedor, para no superar nunca sus límites contratados.
//  · RateGate: reparte las peticiones en el tiempo (máximo N por segundo) para no saturar a un proveedor.

export class ProviderError extends Error {
  // kind: 'rate-limit' | 'quota' | 'server' | 'timeout' | 'network' | 'client' | 'parse' | 'open' | 'budget' | 'coverage'
  constructor(kind, message, { status = null, retryAfterMs = null } = {}) {
    super(message); this.kind = kind; this.status = status; this.retryAfterMs = retryAfterMs;
  }
}

// Retry-After puede venir en segundos o como fecha HTTP.
export function parseRetryAfter(v, now = Date.now()) {
  if (v == null || v === '') return null;
  const s = String(v).trim();
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s) * 1000);
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : Math.max(0, t - now);
}

export async function request(url, { headers = {}, timeoutMs = 15000, method = 'GET', fetchImpl = fetch } = {}) {
  let res;
  try {
    res = await fetchImpl(url, { method, headers, signal: AbortSignal.timeout(timeoutMs), redirect: 'follow' });
  } catch (e) {
    if (e.name === 'TimeoutError' || e.name === 'AbortError') throw new ProviderError('timeout', `sin respuesta en ${Math.round(timeoutMs / 1000)} s`);
    throw new ProviderError('network', `sin conexión (${e.cause?.code || e.message})`);
  }
  const retryAfterMs = parseRetryAfter(res.headers.get('retry-after'));
  const buf = Buffer.from(await res.arrayBuffer());
  if (res.status === 429) throw new ProviderError('rate-limit', `HTTP 429 (límite de peticiones)${retryAfterMs != null ? `, Retry-After ${Math.round(retryAfterMs / 1000)} s` : ''}: ${short(buf)}`, { status: 429, retryAfterMs });
  if (res.status === 402) throw new ProviderError('quota', `HTTP 402 (cupo del plan agotado): ${short(buf)}`, { status: 402, retryAfterMs });
  if (res.status >= 500) throw new ProviderError('server', `HTTP ${res.status}: ${short(buf)}`, { status: res.status, retryAfterMs });
  if (res.status >= 400) throw new ProviderError('client', `HTTP ${res.status}: ${short(buf)}`, { status: res.status });
  return { status: res.status, headers: res.headers, body: buf };
}
const short = (buf) => buf.toString('utf8', 0, 180).replace(/\s+/g, ' ').trim();

// Reintentos controlados SOLO para errores transitorios (5xx, sin respuesta, red). Nunca para 4xx ni 429.
export async function withRetries(fn, { tries = 2, baseMs = 800, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), onRetry = () => {} } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    try { return await fn(i); } catch (e) {
      last = e;
      const transient = e instanceof ProviderError && ['server', 'timeout', 'network'].includes(e.kind);
      if (!transient || i === tries - 1) break;
      const wait = e.retryAfterMs != null ? Math.min(e.retryAfterMs, 10000) : baseMs * 2 ** i + Math.random() * 300;
      onRetry(e);
      await sleep(wait);
    }
  }
  throw last;
}

export class CircuitBreaker {
  constructor(name, { failureThreshold = 3, baseCooldownMs = 60000, maxCooldownMs = 30 * 60000, now = () => Date.now() } = {}) {
    Object.assign(this, { name, failureThreshold, baseCooldownMs, maxCooldownMs, now });
    this.state = 'closed'; this.failures = 0; this.openUntil = 0; this.opens = 0; this.lastError = null; this.lastErrorAt = null; this.probing = false;
  }
  canRequest() {
    if (this.state === 'closed') return true;
    if (this.state === 'open' && this.now() >= this.openUntil) { this.state = 'half-open'; this.probing = false; }
    if (this.state === 'half-open' && !this.probing) { this.probing = true; return true; } // una sola petición de prueba
    return false;
  }
  success() { this.state = 'closed'; this.failures = 0; this.probing = false; this.opens = 0; }
  failure(err) {
    this.lastError = err?.message || String(err); this.lastErrorAt = this.now();
    if (err instanceof ProviderError && (err.kind === 'client' || err.kind === 'parse' || err.kind === 'coverage')) { this.probing = false; return; } // no es un fallo del servicio
    // 429/402: abrir de inmediato y respetar Retry-After (o hasta el reinicio del cupo)
    if (err instanceof ProviderError && (err.kind === 'rate-limit' || err.kind === 'quota')) {
      return this.open(err.retryAfterMs ?? (err.kind === 'quota' ? msToUtcMidnight(this.now()) : this.baseCooldownMs));
    }
    this.failures++;
    if (this.state === 'half-open' || this.failures >= this.failureThreshold) {
      this.open(Math.min(this.maxCooldownMs, this.baseCooldownMs * 2 ** this.opens));
    }
    this.probing = false;
  }
  open(ms) { this.state = 'open'; this.openUntil = this.now() + ms; this.opens++; this.failures = 0; this.probing = false; }
  info() { return { state: this.state === 'open' && this.now() >= this.openUntil ? 'half-open' : this.state, openUntil: this.state === 'open' ? this.openUntil : null, lastError: this.lastError, lastErrorAt: this.lastErrorAt }; }
}
export const msToUtcMidnight = (now = Date.now()) => { const d = new Date(now); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 2) - now; };

// Cupos por ventana. Cada «unidad» es lo que el proveedor cuenta como una llamada (p. ej. una ubicación).
export class Budget {
  constructor({ perMinute = Infinity, perHour = Infinity, perDay = Infinity, perMonth = Infinity } = {}, now = () => Date.now()) {
    this.limits = { minute: perMinute, hour: perHour, day: perDay, month: perMonth }; this.now = now;
    this.used = { minute: [0, 0], hour: [0, 0], day: [0, 0], month: [0, 0] }; // [ventana, usado]
  }
  key(w, t = this.now()) {
    const d = new Date(t);
    return w === 'minute' ? Math.floor(t / 60000) : w === 'hour' ? Math.floor(t / 3600000) : w === 'day' ? Math.floor(t / 86400000) : d.getUTCFullYear() * 12 + d.getUTCMonth();
  }
  remaining() {
    let min = Infinity;
    for (const w of Object.keys(this.limits)) {
      const k = this.key(w); const used = this.used[w][0] === k ? this.used[w][1] : 0;
      min = Math.min(min, this.limits[w] - used);
    }
    return min;
  }
  remainingIn(w) { const k = this.key(w); return this.limits[w] - (this.used[w][0] === k ? this.used[w][1] : 0); }
  take(n = 1) {
    if (this.remaining() < n) return false;
    for (const w of Object.keys(this.limits)) { const k = this.key(w); if (this.used[w][0] !== k) this.used[w] = [k, 0]; this.used[w][1] += n; }
    return true;
  }
  snapshot() {
    const out = {};
    for (const w of Object.keys(this.limits)) { const k = this.key(w); out[w] = { used: this.used[w][0] === k ? this.used[w][1] : 0, limit: Number.isFinite(this.limits[w]) ? this.limits[w] : null }; }
    return out;
  }
  restore(s) { if (!s) return; for (const w of Object.keys(this.limits)) if (s[w]) this.used[w] = [s[w].k ?? this.key(w), s[w].used || 0]; }
  dump() { const o = {}; for (const w of Object.keys(this.limits)) o[w] = { k: this.used[w][0], used: this.used[w][1] }; return o; }
}

// Reparte las peticiones: como máximo `perSecond` por segundo y `concurrency` a la vez.
export class RateGate {
  constructor(perSecond = 5, concurrency = 4) { this.interval = 1000 / perSecond; this.next = 0; this.active = 0; this.concurrency = concurrency; this.high = []; this.low = []; }
  // high = petición de un usuario esperando: pasa por delante de las actualizaciones programadas
  async run(fn, high = false) {
    await new Promise((r) => { (high ? this.high : this.low).push(r); this.pump(); });
    try { return await fn(); } finally { this.active--; this.pump(); }
  }
  get queued() { return this.high.length + this.low.length; }
  pump() {
    while ((this.high.length || this.low.length) && this.active < this.concurrency) {
      const now = Date.now(); const at = Math.max(now, this.next); this.next = at + this.interval; this.active++;
      const r = (this.high.length ? this.high : this.low).shift(); setTimeout(r, at - now);
    }
  }
}

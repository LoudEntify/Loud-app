// lib/rateLimit.js
// ─────────────────────────────────────────────────────────────
// A fixed-window counter, held in the memory of one server instance.
//
// ── WHAT THIS IS AND IS NOT, SAID FIRST ───────────────────────
// It is NOT a distributed rate limit. Vercel runs many instances, each
// with its own copy of this map, so the effective ceiling is the
// configured limit multiplied by however many instances happen to be
// warm. A determined attacker who spreads requests across connections
// gets more through than the number below suggests.
//
// It is still worth having, and the reason is proportionality. The
// routes using it are open by design and write to tables nothing reads
// back into a user-facing surface. The realistic abuse is a script in a
// loop, and a script in a loop is exactly what a per-instance counter
// stops — it lands on one warm instance and hits the wall immediately.
//
// A real distributed limit needs shared state (Vercel KV, Upstash, a
// Postgres counter). That is a dependency and an operational cost, and
// taking it on for a diagnostics endpoint would be the wrong trade
// today. Written down here rather than discovered later: if these tables
// ever start feeding something users see, this needs replacing, and the
// replacement is a shared store, not a bigger map.
//
// Fixed window, not sliding: a sliding window needs a timestamp list per
// key, which is more memory and more bookkeeping than a throwaway
// counter deserves. The cost is that a burst can straddle a boundary and
// land 2x the limit. For this purpose that is fine.
// ─────────────────────────────────────────────────────────────

const buckets = new Map();

// Bounded so a spray of unique keys (spoofed forwarded-for headers) can
// never grow this without limit — that would turn a rate limiter into
// the memory-exhaustion bug it exists to prevent. On overflow the whole
// map is dropped: crude, self-healing, and cheaper than an LRU nobody
// will maintain.
const MAX_KEYS = 10000;

/**
 * @returns {{ ok: boolean, remaining: number, retryAfterSec: number }}
 */
export function rateLimit(key, { limit = 60, windowMs = 60000 } = {}) {
  const now = Date.now();

  if (buckets.size > MAX_KEYS) buckets.clear();

  const entry = buckets.get(key);
  if (!entry || now >= entry.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, remaining: limit - 1, retryAfterSec: Math.ceil(windowMs / 1000) };
  }

  entry.count += 1;
  const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
  if (entry.count > limit) return { ok: false, remaining: 0, retryAfterSec };
  return { ok: true, remaining: limit - entry.count, retryAfterSec };
}

/**
 * Best-effort client identity for rate limiting.
 *
 * x-forwarded-for is client-controlled in general, but on Vercel the
 * platform sets x-real-ip / the leftmost forwarded entry itself. Treated
 * as a hint, never as an identity: nothing is authorised on the basis of
 * this, it only decides who shares a counter with whom.
 */
export function clientKey(request, salt = '') {
  const ip =
    request.headers.get('x-real-ip') ||
    (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() ||
    'unknown';
  return `${salt}:${ip}`;
}

// ── A limit every server shares (30 Dec 2026) ──────────────────
// The counter above lives in one server's memory. For the routes where
// a script could cost money or fill a table (booking, invites, checkout,
// cash-out, closing an account, upload links, pairing a camera) the
// count is kept in the database instead, in one statement
// (public.rate_limit_hit, migration 20261230170000), so it is the same
// number whichever server answers.
//
// If the database cannot be asked, the request is counted in memory and
// let through on that count: a limiter that fails closed would turn a
// slow database into a site nobody can use.

/**
 * @param admin  the service-role client
 * @param key    who and what, e.g. `booking:u:<user id>`
 * @returns {Promise<{ ok: boolean, shared: boolean, retryAfterSec: number }>}
 */
export async function sharedRateLimit(admin, key, { limit = 30, windowSeconds = 60 } = {}) {
  const bucket = String(key).slice(0, 200);
  try {
    const { data, error } = await admin.rpc('rate_limit_hit', { p_bucket: bucket, p_limit: limit, p_window_seconds: windowSeconds });
    if (error) throw error;
    return { ok: data !== false, shared: true, retryAfterSec: windowSeconds };
  } catch {
    const r = rateLimit(bucket, { limit, windowMs: windowSeconds * 1000 });
    return { ok: r.ok, shared: false, retryAfterSec: r.retryAfterSec };
  }
}

/**
 * The limits by name, in one place, so a route says what it is and this
 * file says how often. Per signed-in user where there is one, per
 * address otherwise.
 */
export const LIMITS = Object.freeze({
  booking: { limit: 30, windowSeconds: 3600 },
  invite_accept: { limit: 20, windowSeconds: 600 },
  stage: { limit: 120, windowSeconds: 60 },
  checkout: { limit: 10, windowSeconds: 600 },
  cashout: { limit: 5, windowSeconds: 3600 },
  account_close: { limit: 5, windowSeconds: 3600 },
  artist_search: { limit: 60, windowSeconds: 60 },
  upload_link: { limit: 30, windowSeconds: 600 },
  camera_pair: { limit: 30, windowSeconds: 600 },
  message_send: { limit: 60, windowSeconds: 300 },
  message_report: { limit: 10, windowSeconds: 3600 },
  clip_cut: { limit: 20, windowSeconds: 3600 },
});

/**
 * Count this request against a named limit.
 * @returns {Promise<null | { status: 429, error: string, retryAfterSec: number }>} null when it may go ahead
 */
export async function overLimit(admin, name, { userId = null, request = null } = {}) {
  const rule = LIMITS[name];
  if (!rule) throw new Error(`overLimit: no limit named ${name}`);
  const who = userId ? `u:${userId}` : clientKey(request, 'ip');
  const r = await sharedRateLimit(admin, `${name}:${who}`, rule);
  if (r.ok) return null;
  return { status: 429, error: 'That is too many tries in a short time. Wait a little and try again.', retryAfterSec: r.retryAfterSec };
}

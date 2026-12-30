// A fetch that is never answered from a cache.
//
// ── WHY (29 Dec) ───────────────────────────────────────────────
// Next 14 keeps the answer to a server-side fetch() GET and gives it
// again to the next identical request, for as long as the deployment
// lives, unless the request says otherwise. The Supabase client reads
// with fetch() GETs. So a server read of the same row by the same
// address could be answered with what the row held the first time it
// was asked for.
//
// Seen on staging, in Supabase's own request log: on 25, 26 and 27 Dec
// the post-show question for show 1b938d50 wrote a "recorder_storage"
// note each time it was asked, although it first reads whether one
// exists. On each of those three occasions no read reached the
// database at all: not the note, not the show, not its recordings. Only
// the write did (a POST is never cached). The reads were answered from
// the first, empty, answer of 25 Dec 15:32. The route even declares
// `dynamic = 'force-dynamic'`, which was supposed to rule this out.
//
// For a service-role client this is wrong everywhere it can happen: a
// show's state, a recording's row, and, through `auth.getUser`, whether
// a session is still valid. `no-store` on every request settles it at
// the one place all of them pass through (lib/supabaseAdmin.js).
//
// Pure apart from the fetch it calls. `fetchImpl` is for the tests.
export function freshFetch(input, init = {}, fetchImpl = globalThis.fetch) {
  return fetchImpl(input, { ...init, cache: 'no-store' });
}

// ── A time limit on every call (30 Dec 2026) ───────────────────
// A request to the database or its storage that has not answered in
// SERVER_CALL_TIMEOUT_MS is given up on, so a route answers "try again"
// instead of hanging until the platform kills it. A caller that brings
// its own signal keeps it.
export const SERVER_CALL_TIMEOUT_MS = 15000;
export function timedFetch(input, init = {}, fetchImpl = globalThis.fetch, ms = SERVER_CALL_TIMEOUT_MS) {
  const signal = init.signal || (typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined);
  return freshFetch(input, { ...init, ...(signal ? { signal } : {}) }, fetchImpl);
}

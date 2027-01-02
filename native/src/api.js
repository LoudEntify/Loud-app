// native/src/api.js — the native app is a client of the same API as the web
// app (docs/BUILD_PLAN.md Phase 4: "a new client, not a new backend").
import { API_BASE } from './config';

function mintId() { return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 10)}`; }

export const API_TIMEOUT_MS = 20000;
export const NO_ANSWER = 'We could not reach Loudentify. Check your connection and try again.';

export async function api(path, { method = 'GET', body, accessToken, timeoutMs = API_TIMEOUT_MS } = {}) {
  const headers = { 'content-type': 'application/json', 'x-correlation-id': mintId() };
  if (accessToken) headers.authorization = `Bearer ${accessToken}`;
  // Given up on after 20 seconds. A phone on a weak signal otherwise
  // waits on a request that will never answer, with a spinner and no way
  // on. A request that never reached the server is an answer like any
  // other: status 0, and words a person can act on.
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: stop.signal });
  } catch (e) {
    return { ok: false, status: 0, data: { error: NO_ANSWER }, offline: true };
  } finally { clearTimeout(timer); }
  let data = null; try { data = await res.json(); } catch { data = null; }
  return { ok: res.ok, status: res.status, data };
}

'use client';
// lib/viewerApi.js — fetch helpers for the viewer routes. Every call
// carries a correlation id and, when signed in, the session token.
import { apiHeaders } from './telemetry';

export const API_TIMEOUT_MS = 20000;
export const NO_ANSWER = 'We could not reach Loudentify. Check your connection and try again.';

export async function api(path, { method = 'GET', body, accessToken, correlationId } = {}) {
  const headers = apiHeaders(accessToken ? { authorization: `Bearer ${accessToken}` } : {}, correlationId);
  // Given up on after 20 seconds, and a request that never reached the
  // server is an answer like any other (status 0, words a person can act
  // on) instead of an exception each screen has to remember to catch.
  let res;
  try {
    res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), ...(typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? { signal: AbortSignal.timeout(API_TIMEOUT_MS) } : {}) });
  } catch (e) {
    return { ok: false, status: 0, data: { error: NO_ANSWER }, correlationId: null, offline: true };
  }
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  return { ok: res.ok, status: res.status, data, correlationId: res.headers.get('x-correlation-id') };
}

export function newIdempotencyKey() {
  try { return crypto.randomUUID(); } catch { return `k-${Date.now()}-${Math.random().toString(16).slice(2)}`; }
}

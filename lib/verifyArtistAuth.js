// lib/verifyArtistAuth.js
// ─────────────────────────────────────────────────────────────
// Server-side artist-auth check for API routes. Reads a
// `Authorization: Bearer <access_token>` header (the session token
// lib/supabaseAuth.js's client already holds after signIn/signUp),
// verifies it via the service-role client (the only client trusted to
// resolve an arbitrary JWT to its user, same 'server-only' guard as
// lib/supabaseAdmin.js itself), then confirms the matching profiles row
// has role:'artist' -- auth alone only proves WHO the caller is;
// membership in profiles with role:'artist' is what proves they're
// allowed to claim a performer slot.
//
// Returns { user, profile } on success, or { error, status } on
// failure -- callers return that directly as the route's response body/
// status, matching the plain-NextResponse style every route in app/api/
// already uses, rather than this throwing.
// ─────────────────────────────────────────────────────────────

import 'server-only';
import { getSupabaseAdmin } from './supabaseAdmin';
import { rateLimit } from './rateLimit';

// A ceiling on how often one account may call the API, on every route
// that asks who is calling (30 Dec 2026). A show's own screens send a
// heartbeat every three seconds and a handful of other calls; this is
// many times that. It is counted in this server's memory: it stops a
// script in a loop, and costs nothing per request. The routes where a
// loop would cost money or fill a table also ask the shared limit
// (lib/rateLimit.js LIMITS).
const PER_USER = { limit: 600, windowMs: 60000 };
const busy = (userId) => (rateLimit(`user:${userId}`, PER_USER).ok ? null : { error: 'Too many requests at once. Wait a moment and try again.', status: 429 });
const SIGNED_OUT = 'You are signed out. Sign in again to carry on.';

export async function verifyArtistAuth(request) {
  const authHeader = request.headers.get('authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (!token) {
    return { error: SIGNED_OUT, status: 401 };
  }

  const admin = getSupabaseAdmin();
  const { data: userData, error: userErr } = await admin.auth.getUser(token);
  if (userErr || !userData?.user) {
    return { error: SIGNED_OUT, status: 401 };
  }
  {
    const stop = busy(userData.user.id);
    if (stop) return stop;
  }

  const { data: profile, error: profileErr } = await admin
    .from('profiles')
    .select('*')
    .eq('id', userData.user.id)
    .maybeSingle();
  if (profileErr || !profile) {
    return { error: 'No profile found for this account', status: 403 };
  }
  if (profile.role !== 'artist') {
    return { error: 'This action requires an artist account', status: 403 };
  }

  return { user: userData.user, profile };
}

// Session-only verification: proves WHO is asking, without requiring an
// artist role.
//
// Needed because the viewer -> artist upgrade is, by definition, made by
// someone who is not yet an artist -- verifyArtistAuth would 403 the
// exact request that is supposed to make them one. Kept in this file
// rather than a new one so both checks are read together and nobody
// reaches for the wrong one by accident.
export async function verifySession(request) {
  const authHeader = request.headers.get('authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (!token) {
    return { error: SIGNED_OUT, status: 401 };
  }

  const admin = getSupabaseAdmin();
  const { data: userData, error: userErr } = await admin.auth.getUser(token);
  if (userErr || !userData?.user) {
    return { error: SIGNED_OUT, status: 401 };
  }
  {
    const stop = busy(userData.user.id);
    if (stop) return stop;
  }

  const { data: profile } = await admin
    .from('profiles')
    .select('*')
    .eq('id', userData.user.id)
    .maybeSingle();

  return { user: userData.user, profile: profile || null };
}

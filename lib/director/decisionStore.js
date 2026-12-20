// lib/director/decisionStore.js — writing a decision down
// (docs/DIRECTOR_DATA_SPEC.md stream B5, table `director_decisions`).
//
// Two rules, both from docs/CLAUDE.md:
//   - "The show must never stop." Writing the record is never a reason
//     for a cut to fail or to wait: every write here is bounded by a
//     short timeout and every error is swallowed and counted.
//   - The table is closed to every browser key (RLS on, no policies).
//     Only a server route holding the service role writes to it, after
//     it has already checked that the caller owns the show.
//
// One session per show, with the show's own id, so a decision joins to
// the show, its reactions and its recording without a lookup table.
import { randomUUID } from 'node:crypto';
import { DECISION_SCHEMA } from './decisionLog.js';

export const LOG_TIMEOUT_MS = 1200;
const opened = new Set();   // sessions this server process has already made sure of

const bounded = (work, ms = LOG_TIMEOUT_MS) => Promise.race([work, new Promise((resolve) => { setTimeout(() => resolve({ timedOut: true }), ms); })]);

export async function ensureSession(admin, show) {
  if (opened.has(show.id)) return true;
  const { error } = await admin.from('director_sessions').upsert(
    { id: show.id, kind: 'show', show_id: show.room_name || String(show.id), artist_id: show.artist_id || null, started_at: show.actual_started_at || new Date().toISOString(), app_version: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || null, schema_version: DECISION_SCHEMA },
    { onConflict: 'id', ignoreDuplicates: true },
  );
  if (error) return false;
  opened.add(show.id);
  return true;
}

/**
 * Write one decision. Resolves { ok } and never rejects. `payload` is
 * from decisionLog.js; a null payload is "nothing to write".
 */
export async function logDecision(admin, { show, payload, source, deviceId = null, slot = null, at = Date.now() } = {}) {
  if (!admin || !show?.id || !payload) return { ok: false, skipped: true };
  try {
    const done = await bounded((async () => {
      if (!(await ensureSession(admin, show))) return { ok: false };
      const { error } = await admin.from('director_decisions').insert({
        session_id: show.id, decision_id: randomUUID(), kind: 'intent', device_id: deviceId, slot,
        source, decided_at: new Date(at).toISOString(), payload, schema_version: DECISION_SCHEMA,
      });
      return { ok: !error };
    })());
    return done?.ok ? { ok: true } : { ok: false };
  } catch {
    return { ok: false };
  }
}

/**
 * Write one chunk of the sound facts (lib/audio/soundFacts.js, table
 * `director_audio`). `bins` has been through cleanSoundBins. The device
 * says how long ago its first bin began; the times written are the
 * server's, so no two clocks have to agree. Resolves { ok, kept } and
 * never rejects: `kept` is how many bins the device may now forget.
 */
export async function logAudio(admin, { show, slot = null, bins, track = null, now = Date.now() } = {}) {
  if (!admin || !show?.id || !bins?.b?.length) return { ok: false, kept: 0 };
  try {
    const done = await bounded((async () => {
      if (!(await ensureSession(admin, show))) return { ok: false };
      const startedMs = now - bins.from_ago_ms;
      const showStart = Date.parse(show.actual_started_at);
      const { error } = await admin.from('director_audio').insert({
        session_id: show.id, slot, started_at: new Date(startedMs).toISOString(),
        offset_ms: Number.isFinite(showStart) ? Math.round(startedMs - showStart) : null,
        bin_ms: bins.bin_ms, bins: bins.b, track, schema_version: DECISION_SCHEMA,
      });
      return { ok: !error };
    })());
    return done?.ok ? { ok: true, kept: bins.b.length } : { ok: false, kept: 0 };
  } catch {
    return { ok: false, kept: 0 };
  }
}

/** The show is over: close its session, so the last shot's length is known. Never rejects. */
export async function closeSession(admin, show, endedAt = new Date().toISOString()) {
  if (!admin || !show?.id) return { ok: false };
  try {
    const done = await bounded(admin.from('director_sessions').update({ ended_at: endedAt }).eq('id', show.id).is('ended_at', null));
    opened.delete(show.id);
    return { ok: !done?.error && !done?.timedOut };
  } catch {
    return { ok: false };
  }
}

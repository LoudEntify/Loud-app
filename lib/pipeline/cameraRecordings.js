// A recording per camera, for the director's training data.
//
// Korey, 20 Dec 2026: "A recording per camera, after the LiveKit plan."
//
// The show's own recording (lib/pipeline/livekitEgress.js) is the
// picture as directed: one camera at a time, the one that was chosen.
// A director that learns from it only ever sees the choice that was
// made. What it needs beside each decision is what every OTHER camera
// was showing at that moment, and that is what this keeps: each
// camera's own picture, whole, for the length of the show.
//
// What it is, exactly:
//   - One LiveKit track egress per camera's video track. The picture is
//     written as the phone sent it, not encoded again (LiveKit: H.264
//     becomes MP4, VP8 and VP9 become WebM), so it costs a fraction of
//     a composite.
//   - VIDEO ONLY. A track egress takes one track and it is given the
//     camera's. docs/DIRECTOR_DATA_SPEC.md: "Not collected, ever: ...
//     raw audio", and director_camera_recordings refuses a row that
//     says otherwise (has_audio = false is a check on the table).
//   - Only when the artist allows training use (consent_records), and
//     only during a performance (lib/program.js): Korey, 20 Dec, "the
//     record/data flywheel only fires or takes effect when the perform
//     button is tapped and performance starts." Each performance has its
//     own file per camera; the talking between songs has none.
//
// ── ON, NOW THE LIVEKIT PLAN IS PAID (23 Dec) ──────────────────
// LiveKit's free plan runs two exports at once and the show's composite
// is one of them, so this was built switched off (20 Dec) and waited.
// Korey, 23 Dec: "i have upgraded live kit. Can you now implement the
// playback and recording?" It now runs wherever the recorder itself is
// set up (LiveKit keys and storage), and CAMERA_RECORDINGS=off switches
// it off by name. Where the plan does not allow it LiveKit says no to
// the export, that is reported in the answer, and nothing else happens.
//
// It is a keeper, not a starter: asked every half minute from the
// show's heartbeat, it reads what LiveKit says is being recorded, and
// starts what is missing. So a camera that joins late, or drops and
// comes back as a new track, is picked up; a request that ran out of
// time is finished by the next one; and a second server process asking
// the same question gets the same answer. Nothing here can stop a show:
// every failure is swallowed and reported in the answer.

import { EgressClient, RoomServiceClient } from 'livekit-server-sdk';
import { DirectFileOutput, S3Upload } from '@livekit/protocol';
import { toHttpUrl } from './livekitEgress.js';
import { rolesInRoom, slotOfIdentity } from '../player/liveRoomRules.js';

export const CAMERA_RECORDINGS_V = 1;
/** How often one server process asks, per show. */
export const CAMERA_CHECK_EVERY_MS = 30000;
/** The most cameras recorded at once for one show: a ceiling on the bill. */
export const MAX_CAMERAS_RECORDED = 6;
/** How long the heartbeat will wait for this before carrying on without it. */
export const CAMERA_RECORDINGS_TIMEOUT_MS = 3500;
const ROLES = ['main', 'close', 'side'];
const TRACK_VIDEO = 1;         // livekit.TrackType.VIDEO
const SOURCE_CAMERA = 1;       // livekit.TrackSource.CAMERA
const FAILED = new Set([4, 5, 'EGRESS_FAILED', 'EGRESS_ABORTED']);   // livekit.EgressStatus

/** Its own bucket if one is named; otherwise the recordings bucket, under its own folder. */
export const bucketFor = (env = process.env) => env.CAMERA_RECORDINGS_BUCKET || env.LIVEKIT_S3_BUCKET || null;

/** Is this switched on, and can it run? { on, reason }. */
export function cameraRecordingsOn(env = process.env) {
  if (env.CAMERA_RECORDINGS === 'off') return { on: false, reason: 'off' };
  // Only where the real recorder is in use. A development or test server may hold LiveKit keys and still record with the stand-in.
  if (env.EGRESS_MODE !== 'livekit') return { on: false, reason: 'no_recorder' };
  if (!(env.LIVEKIT_API_KEY && env.LIVEKIT_API_SECRET && env.LIVEKIT_URL)) return { on: false, reason: 'no_livekit' };
  const { LIVEKIT_S3_ACCESS_KEY: a, LIVEKIT_S3_SECRET: s, LIVEKIT_S3_ENDPOINT: e, LIVEKIT_S3_REGION: r } = env;
  if (!(a && s && e && r && bucketFor(env))) return { on: false, reason: 'no_storage' };
  return { on: true, reason: null };
}

/** A record of one export that is a single track (not the show's composite). */
export const isTrackEgress = (e) => e?.request?.case === 'track';
const trackOf = (e) => e?.request?.value?.trackId || null;

/**
 * The cameras in the room and the job each holds, from LiveKit's list
 * of who is there. Performers' own devices and paired cameras only:
 * a viewer, a controller and the compositor's own browser publish no
 * camera and are not cameras if they did.
 * → [{ identity, trackSid, role, slot }]
 */
export function camerasToRecord(participants = []) {
  const cams = [];
  for (const p of Array.isArray(participants) ? participants : []) {
    const identity = p?.identity;
    if (typeof identity !== 'string' || !(identity.startsWith('contestant-') || identity.startsWith('camfeed-'))) continue;
    const track = (p.tracks || []).find((t) => t && t.sid && Number(t.type) === TRACK_VIDEO && Number(t.source ?? SOURCE_CAMERA) === SOURCE_CAMERA && !t.muted);
    if (track) cams.push({ identity, trackSid: track.sid });
  }
  const roles = rolesInRoom(cams);
  return cams.map((c) => {
    const role = roles.get(c.identity);
    return { ...c, role: ROLES.includes(role) ? role : 'spare', slot: slotOfIdentity(c.identity) || 'a' };
  });
}

/**
 * Where one camera's file goes. No extension: LiveKit adds the one that
 * fits how the phone encoded the picture, and the finished row carries
 * the name it chose.
 */
export function cameraRecordingPath({ showId, performance = null, slot, role, trackSid, now = Date.now() }) {
  const safe = (s) => String(s || '').replace(/[^A-Za-z0-9_-]/g, '');
  const song = Number.isInteger(performance) && performance > 0 ? `p${performance}-` : '';
  return `training/cameras/${safe(showId)}/${song}${safe(slot) || 'a'}-${safe(role) || 'spare'}-${safe(trackSid)}-${Math.floor(now)}`;
}

function fileFor(filepath, env) {
  return new DirectFileOutput({
    filepath,
    output: { case: 's3', value: new S3Upload({ accessKey: env.LIVEKIT_S3_ACCESS_KEY, secret: env.LIVEKIT_S3_SECRET, region: env.LIVEKIT_S3_REGION, endpoint: String(env.LIVEKIT_S3_ENDPOINT).replace(/\/+$/, ''), bucket: bucketFor(env), forcePathStyle: true }) },
  });
}

function realClients(env) {
  const url = toHttpUrl(env.LIVEKIT_URL);
  return { egress: new EgressClient(url, env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET), rooms: new RoomServiceClient(url, env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET) };
}

const asked = new Map();
/** Has this process asked about this show in the last half minute? */
export function dueForCameraCheck(showId, now = Date.now()) {
  if (now - (asked.get(showId) || 0) < CAMERA_CHECK_EVERY_MS) return false;
  asked.set(showId, now);
  return true;
}
export function forgetCameraCheck(showId) { asked.delete(showId); }

/** Does this artist allow their shows to be used for training? No record is yes: it is asked at sign-up and can be switched off. */
export async function trainingAllowedFor(admin, artistId) {
  const { data } = await admin.from('consent_records').select('granted').eq('user_id', artistId).eq('consent_type', 'training_data').order('recorded_at', { ascending: false }).limit(1);
  return data?.[0] ? Boolean(data[0].granted) : true;
}

const nsToIso = (ns) => { const n = Number(ns || 0); return n > 0 ? new Date(Math.floor(n / 1e6)).toISOString() : null; };

/**
 * Make what is being recorded match the cameras in the room.
 *
 * @returns { ok, reason?, started, adopted, finished, recording }
 */
export async function keepCameraRecordings(admin, { show, performance = null, trainingAllowed = true, env = process.env, clients = null, ensureSession = null, now = Date.now() } = {}) {
  const sw = cameraRecordingsOn(env);
  if (!sw.on) return { ok: false, reason: sw.reason };
  if (!show?.room_name || !show.actual_started_at || show.actual_ended_at) return { ok: false, reason: 'not_live' };
  if (!trainingAllowed) return { ok: false, reason: 'no_consent' };
  // A camera is recorded for a performance, and not for the talking between (20 Dec).
  if (!(Number.isInteger(performance) && performance > 0)) return { ok: false, reason: 'not_performing' };
  const out = { ok: true, started: 0, adopted: 0, finished: 0, recording: 0 };
  try {
    if (ensureSession && !(await ensureSession(admin, show))) return { ok: false, reason: 'no_session' };
    const lk = clients || realClients(env);
    const [participants, exports, { data: rows }] = await Promise.all([
      lk.rooms.listParticipants(show.room_name),
      lk.egress.listEgress({ roomName: show.room_name, active: true }),
      admin.from('director_camera_recordings').select('egress_id, track_sid, status').eq('session_id', show.id),
    ]);
    const cameras = camerasToRecord(participants);
    const active = (exports || []).filter(isTrackEgress);
    const known = new Map((rows || []).map((r) => [r.egress_id, r]));
    const startMs = Date.parse(show.actual_started_at);
    const row = (cam, egressId, objectPath, at) => ({
      session_id: show.id, slot: cam?.slot || null, role: cam?.role || 'spare', device_identity: cam?.identity || 'unknown', track_sid: cam?.trackSid || null,
      egress_id: egressId, bucket: bucketFor(env), object_path: objectPath, started_at: new Date(at).toISOString(), started_offset_ms: Math.max(0, Math.round(at - startMs)), status: 'recording', has_audio: false, performance, schema_version: CAMERA_RECORDINGS_V,
    });
    const insert = (r) => admin.from('director_camera_recordings').upsert(r, { onConflict: 'egress_id', ignoreDuplicates: true });

    // 1. A recording LiveKit is running that has no row: an earlier
    //    request started it and ran out of time before writing it down.
    for (const e of active) {
      if (known.has(e.egressId)) continue;
      const sid = trackOf(e);
      const cam = cameras.find((c) => c.trackSid === sid) || { trackSid: sid };
      const at = Number(e.startedAt || 0) > 0 ? Math.floor(Number(e.startedAt) / 1e6) : now;
      const { error } = await insert(row(cam, e.egressId, e.request?.value?.output?.value?.filepath || e.fileResults?.[0]?.filename || 'unknown', at));
      if (!error) out.adopted += 1;
    }
    // 2. A camera nothing is recording: start it, then write it down.
    const recorded = new Set(active.map(trackOf));
    let room = Math.max(0, MAX_CAMERAS_RECORDED - active.length);
    for (const cam of cameras) {
      if (recorded.has(cam.trackSid) || room <= 0) continue;
      const filepath = cameraRecordingPath({ showId: show.id, performance, slot: cam.slot, role: cam.role, trackSid: cam.trackSid, now });
      try {
        const info = await lk.egress.startTrackEgress(show.room_name, fileFor(filepath, env), cam.trackSid);
        const { error } = await insert(row(cam, info.egressId, filepath, now));
        if (!error) out.started += 1;
        recorded.add(cam.trackSid); room -= 1;
      } catch (e) { out.lastError = String(e?.message || e).slice(0, 200); }
    }
    // 3. A row still marked recording that LiveKit is no longer running:
    //    the camera left. Its file is finished, and so is its row.
    const running = new Set(active.map((e) => e.egressId));
    for (const r of rows || []) {
      if (r.status !== 'recording' || running.has(r.egress_id)) continue;
      const { error } = await admin.from('director_camera_recordings').update({ status: 'complete', ended_at: new Date(now).toISOString() }).eq('egress_id', r.egress_id).eq('status', 'recording');
      if (!error) out.finished += 1;
    }
    out.recording = recorded.size;
    return out;
  } catch (e) {
    return { ok: false, reason: String(e?.message || e).slice(0, 200) };
  }
}

/**
 * A performance, or the show, has ended. Stop any camera still being
 * recorded and close every row, with the times and the file names
 * LiveKit reports.
 * Runs whether or not the switch is still on, so a show that started
 * with it on is always closed. Never throws.
 */
export async function finishCameraRecordings(admin, { show, env = process.env, clients = null, now = Date.now() } = {}) {
  try {
    const { data: rows } = await admin.from('director_camera_recordings').select('egress_id, object_path, status').eq('session_id', show.id).eq('status', 'recording');
    if (!rows?.length) return { ok: true, finished: 0 };
    let exports = [];
    if (show.room_name && env.LIVEKIT_API_KEY && env.LIVEKIT_API_SECRET && env.LIVEKIT_URL) {
      const lk = clients || realClients(env);
      try { exports = await lk.egress.listEgress({ roomName: show.room_name }); } catch { exports = []; }
      for (const e of exports.filter((x) => isTrackEgress(x) && !Number(x.endedAt || 0))) {
        if (rows.some((r) => r.egress_id === e.egressId)) { try { await lk.egress.stopEgress(e.egressId); } catch { /* already stopping */ } }
      }
    }
    const byId = new Map(exports.map((e) => [e.egressId, e]));
    let finished = 0;
    for (const r of rows) {
      const e = byId.get(r.egress_id);
      const patch = { status: e && FAILED.has(e.status) ? 'failed' : 'complete', ended_at: nsToIso(e?.endedAt) || new Date(now).toISOString() };
      const name = e?.fileResults?.[0]?.filename;
      if (name) patch.object_path = name;
      const { error } = await admin.from('director_camera_recordings').update(patch).eq('egress_id', r.egress_id).eq('status', 'recording');
      if (!error) finished += 1;
    }
    forgetCameraCheck(show.id);
    return { ok: true, finished };
  } catch (e) {
    return { ok: false, reason: String(e?.message || e).slice(0, 200) };
  }
}

/** Run one of the above, but never for longer than the caller can wait. */
export function within(ms, promise) {
  let t;
  return Promise.race([
    Promise.resolve(promise).catch((e) => ({ ok: false, reason: String(e?.message || e).slice(0, 200) })),
    new Promise((resolve) => { t = setTimeout(() => resolve({ ok: false, reason: 'timeout' }), ms); }),
  ]).finally(() => clearTimeout(t));
}

// lib/pipeline/showRecording.js — the recording of a show, from the
// recorder stopping to a row the artist can play.
//
// Korey, 23 Dec 2026: "i have upgraded live kit. Can you now implement
// the playback and recording?"
//
// WHAT WAS MISSING. With the real recorder (LiveKit) the file is written
// to storage some time AFTER the show ends: the recorder has to finish
// encoding and upload it. Ending a show therefore has no file to point
// at, and the only thing that ever wrote the `recordings` row was
// LiveKit's webhook, which has to be switched on in LiveKit's dashboard
// and cannot reach a protected preview address. Staging, 16 December:
// the recorder started, the show ended, and no row was ever written. The
// post-show page said "The recording is still being finalised" and would
// have said so for ever.
//
// WHAT THIS DOES. It asks LiveKit what it recorded for the show's room,
// picks the show's own recording, and checks the file is really in
// storage (lib/egressVerification.js, the same checks the webhook runs).
// The post-show page asks every few seconds until the answer is one of:
//
//   ready       the file is in storage and there is a row to play
//   finalising  the recorder is still running, stopping or uploading
//   failed      the recorder ran and left no usable file
//   none        nothing was recorded for this show
//
// The webhook still works where it is set up. Both write the same row
// (upsert on the file's path), so whichever comes first wins and the
// other changes nothing.
//
// THE RECORDER'S OWN WORDS COME FIRST (24 Dec). The first show on the
// paid LiveKit plan (staging, fa369ba1) recorded for its whole six and a
// half minutes, and then storage refused the file: LiveKit's answer was
// "S3 upload failed: 413 EntityTooLarge". The post-show screen said
// "object not present in the bucket", which is the consequence and not
// the cause, and it went on checking the bucket every five seconds for
// twelve minutes (65 health events for one show). So: when the recorder
// itself reports an error, that is the reason given, and once it has been
// written on the row nobody looks for the file again.
//
// A CAMERA'S OWN FILE IS NOT THE SHOW'S RECORDING. Since 20 December a
// room can also hold one export per camera (lib/pipeline/
// cameraRecordings.js): raw footage kept for training, under
// `training/`. Those must never become a row in `recordings`, which is
// what an artist can make public. `isShowRecording` is the one test of
// that, used here, by the webhook and by /api/egress/verify.
import { EgressClient } from 'livekit-server-sdk';
import { toHttpUrl } from './livekitEgress.js';
import { trainingAllowedFor } from './cameraRecordings.js';

export { recordingLine, recorderCause, RECORDING_POLL_MS, RECORDING_POLL_FOR_MS } from './recordingWords.js';

export const RECORDING_STATES = Object.freeze(['none', 'finalising', 'ready', 'failed']);
/** How long after the recorder stops the upload is waited for before it is called failed. */
export const UPLOAD_GRACE_MS = 5 * 60 * 1000;

// livekit.EgressStatus: 0 starting, 1 active, 2 ending, 3 complete, 4 failed, 5 aborted, 6 limit reached.
const RUNNING = new Set([0, 1, 2, 'EGRESS_STARTING', 'EGRESS_ACTIVE', 'EGRESS_ENDING']);
const BROKEN = new Set([4, 5, 'EGRESS_FAILED', 'EGRESS_ABORTED']);

const requestedFile = (e) => {
  const v = e?.request?.value;
  return v?.fileOutputs?.[0]?.filepath || (v?.output?.case === 'file' ? v.output.value?.filepath : null) || v?.file?.filepath || null;
};

/** Where this export writes (or wrote) its file, as a path in the bucket; null when it writes none. */
export function recordingPathOf(e) {
  const file = (e?.fileResults || e?.file_results || [])[0] || {};
  const p = file.filename || file.location || requestedFile(e);
  return p ? String(p).replace(/^https?:\/\/[^/]+\//, '').replace(/^\/+/, '') : null;
}

/**
 * Is this export the show's own recording: the composed picture, written
 * to a file under `recordings/`? Not one camera's track, not anything
 * under `training/`, and not an export that only streams.
 */
export function isShowRecording(e) {
  if (!e || e.request?.case === 'track' || e.request?.case === 'participant') return false;
  const p = recordingPathOf(e);
  return Boolean(p) && p.startsWith('recordings/') && !p.includes('/training/');
}

const ns = (v) => { const n = Number(v || 0); return n > 0 ? Math.floor(n / 1e6) : 0; };

/**
 * What the exports of a show's room say about its recording. Pure.
 *
 * @param exports  LiveKit's list for the room (any order)
 * @param now      ms
 * @returns { state: 'none' | 'finalising' | 'check' | 'failed', pick, reason, running }
 *   `running`: another recorder of this show is still going or uploading.
 *   'check' means: the recorder finished, now look for the file (`pick`
 *   is the export to verify). The longest finished recording is picked:
 *   a recorder restarted in the middle of a show leaves two files.
 */
export function readRecorder(exports = [], now = Date.now(), { since = 0 } = {}) {
  // `since`: a room's name is made for one show, but it is eight characters, so an export from before this show began is not this show's.
  const mine = (Array.isArray(exports) ? exports : []).filter(isShowRecording).filter((e) => !since || !ns(e.startedAt) || ns(e.startedAt) >= since);
  if (!mine.length) return { state: 'none', pick: null, reason: 'The recorder did not run for this show.' };
  const done = mine.filter((e) => !RUNNING.has(e.status) && !BROKEN.has(e.status));
  const length = (e) => Number(e?.fileResults?.[0]?.duration || 0);
  const pick = [...done].sort((a, b) => length(b) - length(a) || ns(b.endedAt) - ns(a.endedAt))[0] || null;
  const running = mine.some((e) => RUNNING.has(e.status));
  if (pick) return { state: 'check', pick, reason: null, running };
  if (running) return { state: 'finalising', pick: null, reason: null, running };
  // Every one of them broke. One that broke moments ago may still report a file.
  const last = [...mine].sort((a, b) => ns(b.endedAt) - ns(a.endedAt))[0];
  if (last?.fileResults?.[0]?.filename) return { state: 'check', pick: last, reason: null, running: false };
  return { state: 'failed', pick: null, reason: String(last?.error || 'The recorder stopped before it wrote a file.').slice(0, 200), running: false };
}

/** The recorder's own error on a checked row, when it reported one; else null. */
export function recorderErrorOnRow(row) {
  const c = row?.verification?.checks?.egress_ok;
  return row?.verified_at && c && c.pass === false && c.detail ? String(c.detail).slice(0, 200) : null;
}

/** A row that can be played: checked, and its file was found. */
export function rowIsReady(row) {
  if (!row?.storage_path || !row.verified_at) return false;
  const checks = row.verification?.checks;
  return !checks || (checks.file_present?.pass !== false && checks.file_size?.pass !== false);
}

const brief = (row) => (row ? { id: row.id, duration_ms: row.duration_ms ?? null, visibility: row.visibility || 'private', training_copy: Boolean(row.training_copy_path) } : null);

/**
 * The state of a show's recording, bringing the row up to date on the way.
 * Never throws: an answer it cannot work out is 'finalising' with the
 * reason, so the page asks again.
 *
 * @param verify  the file check, for a test; the webhook's own by default
 * @returns { state, reason, recording: { id, duration_ms, visibility } | null }
 */
export async function reconcileShowRecording(admin, { show, env = process.env, client = null, verify = null, now = Date.now() } = {}) {
  if (!admin || !show?.id) return { state: 'none', reason: 'No show.', recording: null };
  try {
    const { data: rows } = await admin.from('recordings').select('id, storage_path, visibility, duration_ms, verified_at, verification, training_copy_path').eq('show_id', show.id).order('duration_ms', { ascending: false, nullsFirst: false });
    const ready = (rows || []).find(rowIsReady);
    if (ready) return { state: 'ready', reason: null, recording: brief(ready) };
    // A row the recorder itself gave up on, once every recorder of the show
    // has had its time: no file is coming, so LiveKit and the bucket are
    // not asked again.
    const gaveUp = (rows || []).map(recorderErrorOnRow).find(Boolean);
    if (gaveUp && show.actual_ended_at && now - Date.parse(show.actual_ended_at) > UPLOAD_GRACE_MS) return { state: 'failed', reason: gaveUp, recording: null };

    // Nothing playable yet. Only LiveKit knows what the recorder did.
    const real = env.EGRESS_MODE === 'livekit' && env.LIVEKIT_API_KEY && env.LIVEKIT_API_SECRET && env.LIVEKIT_URL;
    if (!real && !client) return { state: 'none', reason: 'This show was not recorded.', recording: null };
    if (!show.room_name) return { state: 'none', reason: 'This show had no room, so it was not recorded.', recording: null };
    if (!show.actual_started_at) return { state: 'none', reason: 'This show has not started.', recording: null };
    if (!show.actual_ended_at) return { state: 'finalising', reason: 'The show is still live.', recording: null };

    const lk = client || new EgressClient(toHttpUrl(env.LIVEKIT_URL), env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET);
    const read = readRecorder(await lk.listEgress({ roomName: show.room_name }), now, { since: Date.parse(show.actual_started_at) - 10 * 60 * 1000 });
    if (read.state !== 'check') return { state: read.state, reason: read.reason, recording: null };

    // The file check is the webhook's own (lib/egressVerification.js). It is
    // server-only code, so it is loaded here and not at the top: this file's
    // rules are tested in plain node, and a test hands in a stand-in.
    // Already checked, and the recorder said its upload failed: the answer has not changed. Wait only for another recorder still at work.
    const seen = (rows || []).find((r) => r.storage_path === recordingPathOf(read.pick));
    if (recorderErrorOnRow(seen)) return read.running ? { state: 'finalising', reason: 'The recording is being uploaded.', recording: null } : { state: 'failed', reason: recorderErrorOnRow(seen), recording: null };
    const check = verify || (await import('../egressVerification.js')).verifyEgressResult;
    const result = await check(admin, read.pick, { bucket: env.LIVEKIT_S3_BUCKET || 'recordings', showId: show.id, artistId: show.artist_id });
    const found = result?.checks?.file_present?.pass && result?.checks?.file_size?.pass;
    if (found && result.recordingId) {
      const { data: row } = await admin.from('recordings').select('id, storage_path, title, visibility, duration_ms, has_video, training_allowed, verified_at, verification, training_copy_path').eq('id', result.recordingId).maybeSingle();
      // What the file check does not know: the show's name, that a
      // composed picture is a video, and whether the artist allows it to
      // be used for training. Set once, never overwritten.
      const fix = {};
      if (row && (!row.title || row.title === 'Untitled recording')) fix.title = show.title || 'Recording';
      if (row && row.has_video == null) fix.has_video = true;
      if (row && row.training_allowed == null) fix.training_allowed = await trainingAllowedFor(admin, show.artist_id).catch(() => null);
      if (Object.keys(fix).length) await admin.from('recordings').update(fix).eq('id', result.recordingId);
      return { state: 'ready', reason: null, recording: brief(row || { id: result.recordingId }) };
    }
    // The recorder says it finished and the file is not in storage. Uploads
    // take a while after a long show; after the grace it is not coming.
    // The recorder's own error is the cause; "not in the bucket" is only what follows from it.
    const said = read.pick.error || (result?.checks?.egress_ok?.pass === false ? result.checks.egress_ok.detail : null);
    if (said) return read.running ? { state: 'finalising', reason: 'The recording is being uploaded.', recording: null } : { state: 'failed', reason: String(said).slice(0, 200), recording: null };
    const ended = ns(read.pick.endedAt) || Date.parse(show.actual_ended_at) || now;
    if (read.running || now - ended < UPLOAD_GRACE_MS) return { state: 'finalising', reason: 'The recording is being uploaded.', recording: null };
    return { state: 'failed', reason: String(result?.checks?.file_present?.detail || 'The recorder finished and no file reached storage.').slice(0, 200), recording: null };
  } catch (e) {
    return { state: 'finalising', reason: String(e?.message || e).slice(0, 200), recording: null };
  }
}

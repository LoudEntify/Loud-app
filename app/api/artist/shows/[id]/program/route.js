// /api/artist/shows/:id/program — what is on air (lib/program.js).
//
//   GET   the programme as the server holds it
//   POST  { take, mode, look: { camera, lut, strength }, transition: { type, durationMs }, by }
//         one change, or several at once. The answer is the programme
//         after it. The room is told before the answer is sent, so by
//         the time the screen that asked hears "done", every other
//         screen has been told too.
//
// Auth: verifyArtistAuth (bearer → artist) + loadOwnedShow. A controller
// is a device signed in as the artist, so it comes through the same door.
import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '../../../../../../lib/supabaseAdmin';
import { verifyArtistAuth } from '../../../../../../lib/verifyArtistAuth';
import { correlationFrom, withCorrelation } from '../../../../../../lib/correlation';
import { loadOwnedShow } from '../../../../../../lib/artistShow';
import { recordAuditEvent } from '../../../../../../lib/audit';
import { applyProgramChange, normaliseProgram } from '../../../../../../lib/program';
import { pushRoomState } from '../../../../../../lib/roomNote';
import { directorInputs, cutsPresent } from '../../../../../../lib/director/inputs';
import { programmeDecision, contextOf, sourceFor } from '../../../../../../lib/director/decisionLog';
import { logDecision, startPerformance, endPerformance, ensureSession } from '../../../../../../lib/director/decisionStore';
import { cameraRecordingsOn, keepCameraRecordings, finishCameraRecordings, trainingAllowedFor, within, CAMERA_RECORDINGS_TIMEOUT_MS } from '../../../../../../lib/pipeline/cameraRecordings';
import { soundBeside } from '../../../../../../lib/audio/soundFacts';

const json = (body, status, cid) => withCorrelation(NextResponse.json(body, { status }), cid);

async function owned(request, params) {
  const cid = correlationFrom(request);
  const auth = await verifyArtistAuth(request);
  if (auth.error) return { cid, fail: json({ error: auth.error }, auth.status, cid) };
  const admin = getSupabaseAdmin();
  const o = await loadOwnedShow(admin, params.id, auth.user.id);
  if (o.error) return { cid, fail: json({ error: o.error }, o.status, cid) };
  return { cid, admin, auth, show: o.show, slot: o.slot };
}

export async function GET(request, { params }) {
  const c = await owned(request, params);
  if (c.fail) return c.fail;
  return json({ program: normaliseProgram(c.show.program), look: c.show.look || null }, 200, c.cid);
}

export async function POST(request, { params }) {
  const c = await owned(request, params);
  if (c.fail) return c.fail;
  const { cid, admin, auth, show, slot } = c;
  if (show.actual_ended_at) return json({ error: 'The show has ended.' }, 409, cid);
  let body; try { body = await request.json(); } catch { body = {}; }

  const change = {};
  for (const k of ['take', 'mode', 'look', 'transition', 'perform', 'direction']) if (body[k] !== undefined) change[k] = body[k];
  // Who made it. Only a person's device may say 'artist' or
  // 'controller'; the phone following its cue sheet says 'cue'.
  const by = ['artist', 'controller', 'cue', 'director'].includes(body.by) ? body.by : 'artist';
  let before = show.program;   // the programme this change was made on top of, for the record
  let result = applyProgramChange(show.program, change, { now: Date.now(), by });
  if (result.refused) return json({ error: result.refused, program: result.program }, 400, cid);

  if (result.changed) {
    // ── TWO CHANGES AT ONCE MUST BOTH LAND ───────────────────────
    // Found 13 Dec by the end-to-end suite: choose a transition and
    // press Auto straight after, and the transition was lost. Each
    // request read the programme, changed its own part and wrote the
    // whole thing back, so the second to arrive undid the first. The
    // heartbeat's director has always written only if the programme had
    // not changed since it was read; this route now does the same, and
    // when it has changed it reads again and makes its change on top.
    let error = null; let wrote = false; let base = show.program;
    before = base;
    for (let attempt = 0; attempt < 4 && !wrote; attempt += 1) {
      if (attempt > 0) {
        const { data: fresh } = await admin.from('shows').select('program, look, actual_ended_at').eq('id', show.id).maybeSingle();
        if (!fresh || fresh.actual_ended_at) break;
        base = fresh.program; show.look = fresh.look; before = base;
        result = applyProgramChange(base, change, { now: Date.now(), by });
        if (result.refused) return json({ error: result.refused, program: result.program }, 400, cid);
        if (!result.changed) { wrote = true; break; }   // somebody else already made this change
      }
      const update = { program: result.program };
      // A look for the whole show is also the look the recorder draws.
      if (result.showLook) update.look = result.showLook;
      const pending = admin.from('shows').update(update).eq('id', show.id);
      // A programme that has been written has a count of its changes; one that has not is null.
      const res = await (Number.isInteger(base?.seq) ? pending.eq('program->>seq', String(base.seq)) : pending.is('program', null)).select('id');
      error = res.error || null;
      if (error) break;
      wrote = Boolean(res.data?.length);
    }
    if (!error && !wrote) error = { code: 'busy', message: 'changed underneath four times' };
    if (error) {
      // 42703: the column is not there yet (the website went out before
      // the migration). Said plainly; the picture stays as it is.
      const missing = error.code === '42703' || /program/.test(String(error.message || ''));
      return json({ error: missing ? 'Cutting from here is being switched on. Try again in a minute.' : 'We could not make that change. Try again.' }, 503, cid);
    }
    if (result.showLook) {
      await recordAuditEvent(admin, { actorType: 'artist', actorId: auth.user.id, action: 'show.look_changed', subjectType: 'show', subjectId: show.id, correlationId: cid, before: { look: show.look ?? null }, after: { look: result.showLook } }).catch(() => {});
    }
  }

  // Tell the room, now, whether or not this server thinks it changed:
  // a second press of the same button is how a person says "it did not
  // take", and the room may have been told something else since.
  const showLook = result.showLook || show.look || null;
  // ── WRITTEN DOWN FOR TRAINING (19 Dec 2026) ───────────────────
  // Every change a director would call a decision: who made it, what
  // changed, how long the last shot was held, and the cameras there were
  // to choose from (lib/director/decisionLog.js). Until now the cut
  // overwrote the last one and nothing kept the record. Started before
  // the room is told and collected after, so it costs the cut no time,
  // and it can never fail the cut (lib/director/decisionStore.js).
  // ── WHAT IS WRITTEN DOWN FOR TRAINING ─────────────────────────
  // Korey, 20 Dec: "the record/data flywheel only fires or takes effect
  // when the perform button is tapped and performance starts." So:
  //   - a performance starting or ending is its own row in
  //     `director_performances` (the label), and is not a decision;
  //   - any other change is a decision row only while a performance is
  //     on. A camera taken while the artist is talking is not recorded.
  const perf = result.program.perf;
  const marking = !result.changed || !result.perform ? null : (async () => {
    const who = by === 'controller' ? 'controller' : 'artist';
    if (result.perform === 'start') {
      await startPerformance(admin, { show, slot, perf, track: soundBeside(body.audio)?.track || null, by: who });
      if (cameraRecordingsOn().on) await within(CAMERA_RECORDINGS_TIMEOUT_MS, (async () => keepCameraRecordings(admin, { show, performance: perf.n, trainingAllowed: await trainingAllowedFor(admin, show.artist_id), ensureSession }))());
    } else {
      await endPerformance(admin, { show, n: perf.n, until: perf.until, by: who });
      await within(CAMERA_RECORDINGS_TIMEOUT_MS, finishCameraRecordings(admin, { show }));
    }
  })().catch(() => null);
  const logging = result.changed && !result.perform && perf.on ? (async () => {
    const inputs = await directorInputs(admin, show).catch(() => null);
    return logDecision(admin, {
      show, slot, source: sourceFor(by),
      payload: programmeDecision({ before: normaliseProgram(before), after: result.program, by, startedAtMs: Date.parse(show.actual_started_at), audio: soundBeside(body.audio), context: contextOf({ cameras: cutsPresent(inputs), settings: inputs?.settings, show }) }),
    });
  })().catch(() => null) : null;
  const noted = await pushRoomState(show.room_name, { program: result.program, versusView: show.versus_view, showLook, stageSound: show.stage_sound || null, now: true });
  if (marking) await marking;
  if (logging) await logging;
  return json({ ok: true, program: result.program, look: showLook, changed: result.changed, roomTold: Boolean(noted?.ok) }, 200, cid);
}

// POST /api/artist/shows/:id/tick — the console's heartbeat while live.
// Pushes the current composed layout into the egress (the fake records
// it), runs the delivery check (retry, recreate), and returns what the
// console shows: delivery state, viewers, measured delay, pending stage
// request, open prompt.
import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '../../../../../../lib/supabaseAdmin';
import { verifyArtistAuth } from '../../../../../../lib/verifyArtistAuth';
import { correlationFrom, withCorrelation } from '../../../../../../lib/correlation';
import { loadOwnedShow } from '../../../../../../lib/artistShow';
import { deliveryTick } from '../../../../../../lib/pipeline/lifecycle';
import { supabaseLifecycleStore, egressFor } from '../../../../../../lib/pipeline/store';
import { composeLayout } from '../../../../../../lib/pipeline/compositor';
import { CUT_ROLES } from '../../../../../../lib/liveCuts';
import { lookPlan } from '../../../../../../lib/pipeline/lut';
import { viewerCount, openPrompt } from '../../../../../../lib/showPayload';
import { pushRoomState } from '../../../../../../lib/roomNote';
import { applyProgramChange, normaliseProgram } from '../../../../../../lib/program';
import { nextAutoCut } from '../../../../../../lib/director/autoCut';
import { directorMove, homeMove } from '../../../../../../lib/director/moves';
import { mergeRemote, cleanDeviceState } from '../../../../../../lib/cameraRemote';
import { nudgeCamera } from '../../../../../../lib/cameraNudge';
import { roomForPairing } from '../../../../../../lib/camfeedPairing';
import { directionFromRow } from '../../../../../../lib/direction';
import { isPresentPairing } from '../../../../../../lib/pairingLiveness';

// What the director decides from: the artist's direction and the paired
// cameras in the show's room. Neither changes from one heartbeat to the
// next, and a show's heartbeats arrive every few seconds from every open
// device, so they are kept for a few seconds per server process rather
// than read on every one. The cost: a change of pace on the board, or a
// camera joining, reaches the director within DIRECTOR_INPUTS_MS.
const DIRECTOR_INPUTS_MS = 6000;
const inputsKept = new Map();
async function directorInputs(admin, show) {
  const had = inputsKept.get(show.id);
  if (had && Date.now() - had.at < DIRECTOR_INPUTS_MS) return had;
  const [{ data: directionRow }, { data: pairings }] = await Promise.all([
    admin.from('direction_settings').select('settings').eq('artist_id', show.artist_id).maybeSingle(),
    admin.from('camfeed_pairings').select('id, role, used_at, last_seen_at, revoked_at').eq('created_by', show.artist_id).is('revoked_at', null).eq('target_room', show.room_name),
  ]);
  const kept = { at: Date.now(), settings: directionFromRow(directionRow), cameras: (pairings || []).filter((row) => isPresentPairing(row)).map((row) => ({ id: row.id, role: row.role })) };
  inputsKept.set(show.id, kept);
  if (inputsKept.size > 500) inputsKept.delete(inputsKept.keys().next().value);
  return kept;
}

// After a cut by the director: a move for the camera now on air, and the
// camera just left put back where it started. Each is a request to that
// paired phone (lib/cameraRemote.js), stored on its pairing and followed
// by a nudge so the phone takes it at once.
async function directCamera(admin, { inputs, show, program, cutTo, left, holdMs }) {
  const send = async (role, build) => {
    const cam = inputs.cameras.find((c) => c.role === role);
    if (!cam) return;
    const { data: row } = await admin.from('camfeed_pairings').select('id, remote, device_state, device_identity, target_room, context, slot, role, created_by').eq('id', cam.id).maybeSingle();
    if (!row) return;
    const change = build(row);
    if (!change) return;
    const merged = mergeRemote(row.remote, change);
    if (!merged.changed) return;
    const { error } = await admin.from('camfeed_pairings').update({ remote: merged.remote }).eq('id', row.id);
    if (!error) await nudgeCamera({ room: roomForPairing(row), identity: row.device_identity, seq: merged.remote.seq });
  };
  await Promise.all([
    cutTo !== 'main' ? send(cutTo, (row) => directorMove({ settings: inputs.settings, seed: show.id, cutSeq: program.cutSeq, device: cleanDeviceState(row.device_state), holdMs: holdMs || 6000 })) : null,
    left && left !== 'main' && left !== cutTo ? send(left, (row) => homeMove(row.remote)) : null,
  ]);
}

export async function POST(request, { params }) {
  const cid = correlationFrom(request);
  const auth = await verifyArtistAuth(request);
  if (auth.error) return withCorrelation(NextResponse.json({ error: auth.error }, { status: auth.status }), cid);
  const admin = getSupabaseAdmin();
  const owned = await loadOwnedShow(admin, params.id, auth.user.id);
  if (owned.error) return withCorrelation(NextResponse.json({ error: owned.error }, { status: owned.status }), cid);
  let body; try { body = await request.json(); } catch { body = {}; }
  const { show, slot } = owned;
  const egress = egressFor(show.id);
  let delivery = { state: show.delivery_state };
  // What is on air is the server's to keep (lib/program.js, shows.program).
  // Until 2 December it was whatever the last heartbeat said, and a
  // heartbeat that said nothing was read as "the main camera": two
  // consoles open on one show overwrote each other every few seconds.
  let program = normaliseProgram(show.program);
  let director = null;
  if (show.actual_started_at && !show.actual_ended_at) {
    // Which camera is on air, from the console's Cuts sheet. The console
    // decides it (lib/liveCuts.js has the rules, and runs on the phone so
    // a tap is answered without a round trip); the tick is what carries it
    // into the composed frame and the egress log, so a recorded show knows
    // which camera it was on at every moment. An unknown value is dropped
    // rather than trusted: this is a client-supplied field.
    // AN APP FROM BEFORE 2 DECEMBER still sends its camera here and
    // knows no other way to cut. It is honoured as a change, the same
    // as if it had asked properly, and only when it differs from what
    // is on air. Newer apps and the website send v: 2 and never cut
    // from a heartbeat.
    if (body.v !== 2 && CUT_ROLES.includes(body.cut)) {
      const auto = body.directorMode !== 'manual';
      const legacy = applyProgramChange(program, { take: body.cut, mode: auto ? 'auto' : 'manual' }, { by: auto ? 'cue' : 'artist' });
      if (legacy.changed) {
        const { error: saveError } = await admin.from('shows').update({ program: legacy.program }).eq('id', show.id);
        if (!saveError) program = legacy.program;
      }
    }
    // The director, on Auto (lib/director/autoCut.js). One decision per
    // show, made here because the heartbeat is the one thing every open
    // device of a show sends, and written only over the programme it was
    // decided from: if a person, a cue or another heartbeat changed the
    // programme in the meantime, this cut is dropped and the next
    // heartbeat decides again. Solo shows only; in a Versus the view is
    // the artists' to choose. Never a reason to fail the heartbeat.
    //
    // The answer also says when the next cut is due (`dueInMs`), so a
    // screen can send one heartbeat at that moment and the cut lands on
    // time instead of on whichever heartbeat comes next.
    const startedMs = Date.parse(show.actual_started_at);
    if (show.performance_mode !== 'versus' && program.mode === 'auto') {
      try {
        const inputs = await directorInputs(admin, show);
        const ask = () => nextAutoCut({ program, now: Date.now(), startedAt: startedMs, settings: inputs.settings, cameras: inputs.cameras.map((c) => c.role), seed: show.id });
        let decision = ask();
        if (decision.take) {
          const left = program.cut;
          const made = applyProgramChange(program, { take: decision.take }, { by: 'director' });
          if (made.changed) {
            const unchanged = admin.from('shows').update({ program: made.program }).eq('id', show.id);
            // A programme that has been written has a count of its changes; one that has not is null.
            const { data: wrote } = await (Number.isInteger(show.program?.seq) ? unchanged.eq('program->>seq', String(program.seq)) : unchanged.is('program', null)).select('id');
            if (wrote?.length) {
              program = made.program;
              decision = ask();
              // What the director does with the camera it has cut to, and
              // putting back the one it has left (lib/director/moves.js).
              // Not waited for: the cut is made, the move follows.
              directCamera(admin, { inputs, show, program, cutTo: program.cut, left, holdMs: decision.holdMs }).catch(() => {});
            }
          }
        }
        director = { reason: decision.reason, dueInMs: decision.holdMs == null ? null : Math.max(0, (program.at || startedMs) + decision.holdMs - Date.now()) };
      } catch { /* the show goes on with the camera it has */ }
    }
    const cut = program.cut;
    const layout = composeLayout({ mode: show.performance_mode, view: show.versus_view, orientation: show.orientation, cut, healthy: body.healthy || { a: true, b: true } });
    // The look on screen: the show's own (shows.look, set at booking from the artist's default or changed from the console), with the
    // console's per-tick colour match; an unknown look logs as none rather than failing the tick. The transition in flight, if the
    // console reports one ({ type, direction, startedAtMs, durationMs }), is logged the same way.
    let look = null;
    try { look = lookPlan({ ...(show.look || body.look || {}), colourMatch: body.look?.colourMatch || body.colourMatch || {} }); } catch { look = null; }
    const transition = body.transition && typeof body.transition === 'object' && typeof body.transition.type === 'string' ? body.transition : null;
    try { if (egress.state === 'running') egress.pushFrame({ tMs: Date.now() - Date.parse(show.actual_started_at), layout, look, transition }); } catch { /* the show must never stop because the fake egress could not write */ }
    // Tell the room which camera is on air, for viewers watching there
    // (lib/roomNote.js). Not waited on past the heartbeat's own work and
    // never a reason to fail it.
    const noted = pushRoomState(show.room_name, { program, versusView: show.versus_view, showLook: show.look || null });
    delivery = await deliveryTick(supabaseLifecycleStore(admin), egress, { showId: show.id, correlationId: cid });
    await noted;
  }
  const [viewers, prompt, { data: pending }, { data: fresh }, { data: delays }] = await Promise.all([
    viewerCount(admin, show.id), openPrompt(admin, show),
    admin.from('stage_requests').select('*').eq('show_id', show.id).eq('state', 'pending').order('created_at', { ascending: false }).limit(1),
    admin.from('shows').select('versus_view, delivery_state, youtube_video_id, actual_started_at, actual_ended_at, measured_delay_seconds').eq('id', show.id).single(),
    admin.from('metering_events').select('playback_position_ms, created_at').eq('show_id', show.id).not('playback_position_ms', 'is', null).order('created_at', { ascending: false }).limit(20),
  ]);
  // measured delay: server offset minus the viewers' reported playback position
  let delaySeconds = fresh?.measured_delay_seconds ?? null;
  if (fresh?.actual_started_at && delays?.length) {
    const start = Date.parse(fresh.actual_started_at);
    const samples = delays.map((d) => (Date.parse(d.created_at) - start - Number(d.playback_position_ms)) / 1000).filter((x) => Number.isFinite(x) && x >= 0 && x < 120);
    if (samples.length) { samples.sort((a, b) => a - b); delaySeconds = Math.round(samples[Math.floor(samples.length / 2)] * 100) / 100; await admin.from('shows').update({ measured_delay_seconds: delaySeconds }).eq('id', show.id); }
  }
  return withCorrelation(NextResponse.json({ slot, delivery, viewers, prompt, pendingRequest: pending?.[0] || null, versusView: fresh?.versus_view, youtubeVideoId: fresh?.youtube_video_id, delaySeconds, live: Boolean(fresh?.actual_started_at && !fresh?.actual_ended_at), program, director, look: show.look || null }), cid);
}

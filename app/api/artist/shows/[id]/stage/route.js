// /api/artist/shows/:id/stage — the stage of a group show (docs/GROUP_SHOW.md).
//
// GET   who is in the show and who is on stage. For the host and for
//       every artist who has accepted a seat. Never an invite token.
// POST  { action: 'sound', sound: 'everyone' | 'performer' }
//       The host opens everybody's sound during a performance, or
//       closes it. Only the host.
// POST  { action: 'talk' | 'perform', seat? }
//       The host puts an artist on stage or calls everybody back to
//       talk. The artist on stage may end their own turn. Nobody else
//       can change it (lib/pipeline/groupShow.js decideGroupStage).
//
// Auth: an artist's session (verifyArtistAuth), then their seat in this
// show (loadSeatedShow). The stage is a show-level fact; every change is
// audited.
import { limited } from '../../../../../../lib/apiGuard';
import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '../../../../../../lib/supabaseAdmin';
import { verifyArtistAuth } from '../../../../../../lib/verifyArtistAuth';
import { correlationFrom, withCorrelation } from '../../../../../../lib/correlation';
import { recordAuditEvent } from '../../../../../../lib/audit';
import { isGroupShow, seatOnStage } from '../../../../../../lib/pipeline/groupShow';
import { loadSeatedShow, seatsForScreen, changeGroupStage, changeGroupSound } from '../../../../../../lib/pipeline/groupSeats';
import { pushRoomState } from '../../../../../../lib/roomNote';

export const dynamic = 'force-dynamic';

async function seated(request, params) {
  const cid = correlationFrom(request);
  const auth = await verifyArtistAuth(request);
  if (auth.error) return { cid, out: withCorrelation(NextResponse.json({ error: auth.error }, { status: auth.status }), cid) };
  const admin = getSupabaseAdmin();
  const s = await loadSeatedShow(admin, params.id, auth.user.id);
  if (s.error) return { cid, out: withCorrelation(NextResponse.json({ error: s.error }, { status: s.status }), cid) };
  if (!isGroupShow(s.show)) return { cid, out: withCorrelation(NextResponse.json({ error: 'Not a group show.' }, { status: 409 }), cid) };
  return { cid, auth, admin, ...s };
}

// What a guest's screen needs to know about the show itself. A guest
// cannot read the host's console, so the few facts come from here: no
// stream keys, no programme, nothing a viewer's page is not also given.
const showFacts = (show) => ({ id: show.id, title: show.title, room_name: show.room_name, orientation: show.orientation || null, slated_at: show.slated_at, duration_minutes: show.duration_minutes, actual_started_at: show.actual_started_at || null, actual_ended_at: show.actual_ended_at || null, cancelled_at: show.cancelled_at || null });

const reply = async (admin, { show, seats, slot, me, view, sound }) => ({
  show: showFacts(show),
  mode: 'group', view, onStage: seatOnStage(view), sound: seatOnStage(view) ? sound || 'performer' : 'everyone', mySeat: slot, host: slot === 'a',
  seats: await seatsForScreen(admin, { show: { ...show, versus_view: view }, seats, me }),
});

export async function GET(request, { params }) {
  const c = await seated(request, params);
  if (c.out) return c.out;
  return withCorrelation(NextResponse.json(await reply(c.admin, { show: c.show, seats: c.seats, slot: c.slot, me: c.auth.user.id, view: c.show.versus_view, sound: c.show.stage_sound })), c.cid);
}

export async function POST(request, { params }) {
  const c = await seated(request, params);
  if (c.out) return c.out;
  const { cid, admin, auth, show, seats, slot } = c;
  const stop = await limited(admin, 'stage', { userId: auth.user.id });
  if (stop) return withCorrelation(stop, cid);
  let body; try { body = await request.json(); } catch { body = {}; }
  const note = (view, sound) => pushRoomState(show.room_name, { program: show.program || null, versusView: view, showLook: show.look || null, stageSound: sound, now: true });
  // The host opens everybody's sound during a performance, or closes it.
  if (body.action === 'sound') {
    const r = await changeGroupSound(admin, { show, seats, by: slot, want: body.sound });
    if (!r.ok) return withCorrelation(NextResponse.json({ error: r.error, reason: r.reason }, { status: r.status }), cid);
    if (r.changed) await note(show.versus_view, r.sound);
    if (r.changed) await recordAuditEvent(admin, { actorType: 'artist', actorId: auth.user.id, action: 'show.group_sound_changed', subjectType: 'show', subjectId: show.id, correlationId: cid, before: { sound: show.stage_sound || 'performer' }, after: { sound: r.sound, by: slot } });
    return withCorrelation(NextResponse.json({ ok: true, ...(r.noop ? { noop: r.noop } : {}), ...(await reply(admin, { show, seats, slot, me: auth.user.id, view: show.versus_view, sound: r.sound })) }), cid);
  }
  const r = await changeGroupStage(admin, { show, seats, by: slot, action: body.action, target: body.seat ?? null });
  if (!r.ok) return withCorrelation(NextResponse.json({ error: r.error, reason: r.reason }, { status: r.status }), cid);
  // The page that composes the finished picture reads the stage from the
  // room's note. It is written at once, so the picture changes when the
  // host presses, not at the next heartbeat. It never throws; if it
  // cannot be written the board's heartbeat writes it within seconds.
  if (r.changed) await note(r.view, 'performer');
  if (r.changed) await recordAuditEvent(admin, { actorType: 'artist', actorId: auth.user.id, action: 'show.group_stage_changed', subjectType: 'show', subjectId: show.id, correlationId: cid, before: { view: show.versus_view }, after: { view: r.view, by: slot } });
  return withCorrelation(NextResponse.json({ ok: true, ...(r.noop ? { noop: r.noop } : {}), ...(await reply(admin, { show, seats, slot, me: auth.user.id, view: r.view, sound: r.changed ? 'performer' : show.stage_sound })) }), cid);
}

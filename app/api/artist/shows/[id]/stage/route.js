// /api/artist/shows/:id/stage — the stage of a group show (docs/GROUP_SHOW.md).
//
// GET   who is in the show and who is on stage. For the host and for
//       every artist who has accepted a seat. Never an invite token.
// POST  { action: 'talk' | 'perform', seat? }
//       The host puts an artist on stage or calls everybody back to
//       talk. The artist on stage may end their own turn. Nobody else
//       can change it (lib/pipeline/groupShow.js decideGroupStage).
//
// Auth: an artist's session (verifyArtistAuth), then their seat in this
// show (loadSeatedShow). The stage is a show-level fact; every change is
// audited.
import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '../../../../../../lib/supabaseAdmin';
import { verifyArtistAuth } from '../../../../../../lib/verifyArtistAuth';
import { correlationFrom, withCorrelation } from '../../../../../../lib/correlation';
import { recordAuditEvent } from '../../../../../../lib/audit';
import { isGroupShow, seatOnStage } from '../../../../../../lib/pipeline/groupShow';
import { loadSeatedShow, seatsForScreen, changeGroupStage } from '../../../../../../lib/pipeline/groupSeats';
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

const reply = async (admin, { show, seats, slot, me, view }) => ({
  mode: 'group', view, onStage: seatOnStage(view), mySeat: slot, host: slot === 'a',
  seats: await seatsForScreen(admin, { show: { ...show, versus_view: view }, seats, me }),
});

export async function GET(request, { params }) {
  const c = await seated(request, params);
  if (c.out) return c.out;
  return withCorrelation(NextResponse.json(await reply(c.admin, { show: c.show, seats: c.seats, slot: c.slot, me: c.auth.user.id, view: c.show.versus_view })), c.cid);
}

export async function POST(request, { params }) {
  const c = await seated(request, params);
  if (c.out) return c.out;
  const { cid, admin, auth, show, seats, slot } = c;
  let body; try { body = await request.json(); } catch { body = {}; }
  const r = await changeGroupStage(admin, { show, seats, by: slot, action: body.action, target: body.seat ?? null });
  if (!r.ok) return withCorrelation(NextResponse.json({ error: r.error, reason: r.reason }, { status: r.status }), cid);
  // The page that composes the finished picture reads the stage from the
  // room's note. It is written at once, so the picture changes when the
  // host presses, not at the next heartbeat. It never throws; if it
  // cannot be written the board's heartbeat writes it within seconds.
  if (r.changed) await pushRoomState(show.room_name, { program: show.program || null, versusView: r.view, showLook: show.look || null, now: true });
  if (r.changed) await recordAuditEvent(admin, { actorType: 'artist', actorId: auth.user.id, action: 'show.group_stage_changed', subjectType: 'show', subjectId: show.id, correlationId: cid, before: { view: show.versus_view }, after: { view: r.view, by: slot } });
  return withCorrelation(NextResponse.json({ ok: true, ...(r.noop ? { noop: r.noop } : {}), ...(await reply(admin, { show, seats, slot, me: auth.user.id, view: r.view })) }), cid);
}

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
  const { cid, admin, auth, show } = c;
  if (show.actual_ended_at) return json({ error: 'The show has ended.' }, 409, cid);
  let body; try { body = await request.json(); } catch { body = {}; }

  const change = {};
  for (const k of ['take', 'mode', 'look', 'transition']) if (body[k] !== undefined) change[k] = body[k];
  // Who made it. Only a person's device may say 'artist' or
  // 'controller'; the phone following its cue sheet says 'cue'.
  const by = ['artist', 'controller', 'cue', 'director'].includes(body.by) ? body.by : 'artist';
  const result = applyProgramChange(show.program, change, { now: Date.now(), by });
  if (result.refused) return json({ error: result.refused, program: result.program }, 400, cid);

  if (result.changed) {
    const update = { program: result.program };
    // A look for the whole show is also the look the recorder draws.
    if (result.showLook) update.look = result.showLook;
    const { error } = await admin.from('shows').update(update).eq('id', show.id);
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
  const noted = await pushRoomState(show.room_name, { program: result.program, versusView: show.versus_view, showLook, now: true });
  return json({ ok: true, program: result.program, look: showLook, changed: result.changed, roomTold: Boolean(noted?.ok) }, 200, cid);
}

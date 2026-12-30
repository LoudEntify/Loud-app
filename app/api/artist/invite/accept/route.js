// POST /api/artist/invite/accept { token } — accept a Versus invite (PRD 116)
// or a seat in a group show (docs/GROUP_SHOW.md).
// Marks the invited seat as claimed on show_slots (the pilot's mechanics).
// Versus: also sets shows.artist_b_id (Phase 2's denormalised answer to
// "who is B"). A group show does not: its artists are its seats, and
// artist_b_id would make it look like a pair everywhere a pair is drawn.
// Audited.
import { limited } from '../../../../../lib/apiGuard';
import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '../../../../../lib/supabaseAdmin';
import { verifyArtistAuth } from '../../../../../lib/verifyArtistAuth';
import { correlationFrom, withCorrelation } from '../../../../../lib/correlation';
import { recordAuditEvent } from '../../../../../lib/audit';
import { createBroadcastsForShow } from '../../../../../lib/pipeline/lifecycle';
import { supabaseLifecycleStore } from '../../../../../lib/pipeline/store';

export async function POST(request) {
  const cid = correlationFrom(request);
  const auth = await verifyArtistAuth(request);
  if (auth.error) return withCorrelation(NextResponse.json({ error: auth.error }, { status: auth.status }), cid);
  let body; try { body = await request.json(); } catch { body = {}; }
  const admin = getSupabaseAdmin();
  const stop = await limited(admin, 'invite_accept', { userId: auth.user.id });
  if (stop) return withCorrelation(stop, cid);
  const { data: slot } = await admin.from('show_slots').select('show_id, slot, invited_user_id, claimed_by_user_id').eq('invite_token', body.token || '').maybeSingle();
  if (!slot) return withCorrelation(NextResponse.json({ error: 'This invite is no longer valid.' }, { status: 404 }), cid);
  if (slot.invited_user_id && slot.invited_user_id !== auth.user.id) return withCorrelation(NextResponse.json({ error: 'This invite was sent to someone else.' }, { status: 403 }), cid);
  if (slot.claimed_by_user_id && slot.claimed_by_user_id !== auth.user.id) return withCorrelation(NextResponse.json({ error: 'Someone already accepted this invite.' }, { status: 409 }), cid);
  const { data: show } = await admin.from('shows').select('id, artist_id, slated_at, cancelled_at, performance_mode, title').eq('id', slot.show_id).maybeSingle();
  if (!show || show.cancelled_at) return withCorrelation(NextResponse.json({ error: 'This show was cancelled.' }, { status: 410 }), cid);
  if (show.artist_id === auth.user.id) return withCorrelation(NextResponse.json({ error: 'This is your own show.' }, { status: 409 }), cid);
  const group = show.performance_mode === 'group';
  // The seat the invite is for: b in a Versus, b to j in a group show.
  const { error: seatErr } = await admin.from('show_slots').update({ claimed_by_user_id: auth.user.id, invited_user_id: auth.user.id, invite_accepted_at: new Date().toISOString() }).eq('show_id', slot.show_id).eq('slot', slot.slot);
  if (seatErr) return withCorrelation(NextResponse.json({ error: 'Could not accept. Try again.' }, { status: 503 }), cid);
  if (group) {
    await admin.from('notifications').upsert({ user_id: show.artist_id, kind: 'system', body: `${auth.profile.display_name} accepted your invite to ${show.title}`, href: `/artist/console/${show.id}`, dedupe_key: `group_accepted:${show.id}:${slot.slot}` }, { onConflict: 'user_id,dedupe_key' });
    await recordAuditEvent(admin, { actorType: 'artist', actorId: auth.user.id, action: 'show.group_invite_accepted', subjectType: 'show', subjectId: show.id, correlationId: cid, after: { seat: slot.slot } });
    return withCorrelation(NextResponse.json({ ok: true, showId: show.id, mode: 'group', seat: slot.slot }), cid);
  }
  await admin.from('shows').update({ artist_b_id: auth.user.id }).eq('id', show.id);
  await admin.from('notifications').upsert({ user_id: show.artist_id, kind: 'system', body: `${auth.profile.display_name} accepted your Versus invite`, href: `/artist/console/${show.id}`, dedupe_key: `versus_accepted:${show.id}` }, { onConflict: 'user_id,dedupe_key' });
  await recordAuditEvent(admin, { actorType: 'artist', actorId: auth.user.id, action: 'show.versus_invite_accepted', subjectType: 'show', subjectId: show.id, correlationId: cid });
  // the second channel's broadcast is created now that B is known
  await createBroadcastsForShow(supabaseLifecycleStore(admin), { showId: show.id, correlationId: cid });
  return withCorrelation(NextResponse.json({ ok: true, showId: show.id }), cid);
}

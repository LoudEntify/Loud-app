// POST /api/artist/shows — book a show (PRD 115, 116, 117). Server-side
// validation of the 30-minute rule, the length, the title; the broadcast
// is created at scheduling (PRD 141); reminders still in the future are
// written; a Versus invite reuses the pilot's show_slots mechanics, and
// so does each seat of a group show (docs/GROUP_SHOW.md).
// GET lists the artist's own shows, and group shows they have a seat in.
import { limited } from '../../../../lib/apiGuard';
import { NextResponse } from 'next/server';
import { directionFromRow } from '../../../../lib/direction';
import { randomUUID } from 'node:crypto';
import { getSupabaseAdmin } from '../../../../lib/supabaseAdmin';
import { verifyArtistAuth } from '../../../../lib/verifyArtistAuth';
import { correlationFrom, withCorrelation } from '../../../../lib/correlation';
import { validateBooking, reminderOffsetsDue, bookingLeadMs } from '../../../../lib/schedule';
import { createBroadcastsForShow } from '../../../../lib/pipeline/lifecycle';
import { supabaseLifecycleStore } from '../../../../lib/pipeline/store';
import { recordAuditEvent } from '../../../../lib/audit';
import { youtubeMode } from '../../../../lib/youtube/api';
import { OWN_DELIVERY, youtubeDeliveryOn } from '../../../../lib/delivery';
import { isOwnCoverUrl } from '../../../../lib/showCover';
import { groupShowsOn } from '../../../../lib/pipeline/groupShow';
import { resolveInvitees, inviteToGroup } from '../../../../lib/pipeline/groupSeats';

export async function GET(request) {
  const cid = correlationFrom(request);
  const auth = await verifyArtistAuth(request);
  if (auth.error) return withCorrelation(NextResponse.json({ error: auth.error }, { status: auth.status }), cid);
  const admin = getSupabaseAdmin();
  const { data } = await admin.from('shows').select('*').or(`artist_id.eq.${auth.user.id},artist_b_id.eq.${auth.user.id}`).order('slated_at', { ascending: false }).limit(50);
  // A group show a guest has accepted is theirs to see too. The seat is
  // a show_slots row, not a column on the show, so it is a second read.
  const mine = data || [];
  const { data: seated } = await admin.from('show_slots').select('show_id, slot').eq('claimed_by_user_id', auth.user.id).order('show_id').limit(200);
  const seatByShow = new Map((seated || []).map((r) => [r.show_id, r.slot]));
  const extraIds = [...seatByShow.keys()].filter((id) => !mine.some((s) => s.id === id));
  const { data: guestOf } = extraIds.length ? await admin.from('shows').select('*').in('id', extraIds).eq('performance_mode', 'group') : { data: [] };
  const all = [...mine, ...(guestOf || [])]
    .map((s) => ({ ...s, my_seat: s.artist_id === auth.user.id ? 'a' : s.artist_b_id === auth.user.id ? 'b' : seatByShow.get(s.id) || null }))
    .sort((x, y) => Date.parse(y.slated_at) - Date.parse(x.slated_at)).slice(0, 50);
  // `offers.group`: whether a group show can be booked here, so the
  // booking screen only offers what the server will accept.
  return withCorrelation(NextResponse.json({ shows: all, offers: { group: groupShowsOn(process.env) } }), cid);
}

export async function POST(request) {
  const cid = correlationFrom(request);
  const auth = await verifyArtistAuth(request);
  if (auth.error) return withCorrelation(NextResponse.json({ error: auth.error }, { status: auth.status }), cid);
  const stop = await limited(getSupabaseAdmin(), 'booking', { userId: auth.user.id });
  if (stop) return withCorrelation(stop, cid);
  let body; try { body = await request.json(); } catch { body = {}; }
  // How far ahead a show must be booked: 30 minutes, except on the
  // staging site while we are building (lib/schedule.js bookingLeadMs).
  const v = validateBooking(body, { leadMs: bookingLeadMs({ vercelEnv: process.env.VERCEL_ENV, override: process.env.LOUD_BOOKING_LEAD_MINUTES }) });
  if (!v.ok) return withCorrelation(NextResponse.json({ errors: v.errors }, { status: 400 }), cid);
  const { values } = v;
  const admin = getSupabaseAdmin();
  let inviteeId = values.inviteeId;
  if (values.mode === 'versus' && !inviteeId && values.inviteeUsername) {
    const { data: p } = await admin.from('public_profiles').select('id, role').eq('username', String(values.inviteeUsername).toLowerCase().replace(/^@/, '')).maybeSingle();
    if (!p || p.role !== 'artist') return withCorrelation(NextResponse.json({ errors: { invitee: 'No artist with that username.' } }, { status: 400 }), cid);
    inviteeId = p.id;
  }
  // A cover is one of this artist's own uploads or it is nothing
  // (lib/showCover.js). Any other address is refused: every viewer's
  // phone would fetch it.
  if (values.coverUrl && !isOwnCoverUrl(values.coverUrl, { root: process.env.NEXT_PUBLIC_SUPABASE_URL, userId: auth.user.id })) {
    return withCorrelation(NextResponse.json({ errors: { cover: 'That cover could not be used. Choose it again.' } }, { status: 400 }), cid);
  }
  if (inviteeId === auth.user.id) return withCorrelation(NextResponse.json({ errors: { invitee: 'You cannot invite yourself.' } }, { status: 400 }), cid);
  // A group show (three to ten artists, docs/GROUP_SHOW.md): every
  // invited artist is found before anything is written, so a mistyped
  // name books nothing.
  let groupArtists = null;
  if (values.mode === 'group') {
    if (!groupShowsOn(process.env)) return withCorrelation(NextResponse.json({ errors: { mode: 'Group shows are not open for booking.' } }, { status: 400 }), cid);
    const found = await resolveInvitees(admin, values.invitees, auth.user.id);
    if (!found.ok) return withCorrelation(NextResponse.json({ errors: { invitees: found.error } }, { status: 400 }), cid);
    groupArtists = found.artists;
  }
  const row = {
    artist_id: auth.user.id, artist_name: auth.profile.display_name, room_name: `show-${randomUUID().slice(0, 8)}`, slated_at: values.startAt, state: 'scheduled',
    title: values.title, performance_mode: values.mode, duration_minutes: values.minutes, genre: values.genre, description: values.description, cover_url: values.coverUrl,
    // Where viewers will watch (lib/delivery.js). With real YouTube set
    // up, that is Loudentify itself unless YouTube has been switched on
    // by name. Without it (tests, a local stack) it is the fixture, as
    // it always was.
    delivery: youtubeMode() === 'google' ? (youtubeDeliveryOn(process.env) ? 'youtube' : OWN_DELIVERY) : (process.env.NEXT_PUBLIC_PLAYER_SOURCE_OVERRIDE || 'fixture'), place_id: values.placeId, visibility: 'public',
    orientation: values.orientation,
    // the look on screen starts as the artist's default (Direction settings); changeable per show from the console
    look: directionFromRow((await admin.from('direction_settings').select('settings').eq('artist_id', auth.user.id).maybeSingle()).data).look,
  };
  let { data: show, error } = await admin.from('shows').insert(row).select('*').single();
  // The website can be deployed a minute or two before the database
  // learns the new delivery kind (migration 20261201180000). A booking
  // made in that gap must not fail: it is stored the old way, and the
  // viewer is handed the right kind for it regardless (lib/delivery.js
  // viewerDelivery), so nothing the artist or a viewer sees differs.
  if (error?.code === '23514' && row.delivery === OWN_DELIVERY) {
    ({ data: show, error } = await admin.from('shows').insert({ ...row, delivery: 'youtube' }).select('*').single());
  }
  if (error) return withCorrelation(NextResponse.json({ error: 'Could not book the show. Try again.' }, { status: 500 }), cid);
  // Versus: invite through show_slots (pilot mechanics) + notification
  let inviteToken = null;
  if (values.mode === 'versus' && inviteeId) {
    inviteToken = randomUUID();
    const { data: invitee } = await admin.from('public_profiles').select('username, display_name').eq('id', inviteeId).maybeSingle();
    await admin.from('show_slots').upsert({ show_id: show.id, slot: 'b', invite_token: inviteToken, invited_user_id: inviteeId, invited_username: invitee?.username || null }, { onConflict: 'show_id,slot' });
    await admin.from('notifications').upsert({ user_id: inviteeId, kind: 'versus_invite', body: `${auth.profile.display_name} invited you to a Versus show: ${values.title}`, href: `/artist/invite/${inviteToken}`, dedupe_key: `versus_invite:${show.id}` }, { onConflict: 'user_id,dedupe_key' });
  }
  // Group: a seat and an invite for each artist. If the seats cannot be
  // written the show is taken back: a group show with nobody in it is
  // not what was booked.
  let invites = null;
  if (groupArtists) {
    const seated = await inviteToGroup(admin, { show, hostName: auth.profile.display_name, artists: groupArtists });
    if (!seated.ok) {
      await admin.from('shows').delete().eq('id', show.id);
      return withCorrelation(NextResponse.json({ error: 'Could not book the show. Try again.' }, { status: 500 }), cid);
    }
    invites = seated.invites;
  }
  // reminders still in the future (24h, 4h, 1h, 30m)
  const offsets = reminderOffsetsDue(Date.parse(values.startAt));
  if (offsets.length) {
    await admin.from('notifications').upsert(offsets.map((m) => ({ user_id: auth.user.id, kind: 'show_reminder', body: `${values.title} starts in ${m >= 60 ? `${m / 60} hour${m > 60 ? 's' : ''}` : `${m} minutes`}`, href: `/artist/kit-check?show=${show.id}`, dedupe_key: `show:${show.id}:reminder:${m}` })), { onConflict: 'user_id,dedupe_key', ignoreDuplicates: true });
  }
  // the broadcast(s) are created now, not at show time (PRD 141)
  const store = supabaseLifecycleStore(admin);
  // Only for a show that goes out through YouTube: a show watched on
  // Loudentify needs no broadcast on anybody's channel.
  const bc = store.youtubeOn(show) ? await createBroadcastsForShow(store, { showId: show.id, correlationId: cid }) : { broadcasts: [] };
  await recordAuditEvent(admin, { actorType: 'artist', actorId: auth.user.id, action: 'show.scheduled', subjectType: 'show', subjectId: show.id, correlationId: cid, after: { slated_at: values.startAt, mode: values.mode, minutes: values.minutes, ...(invites ? { seats: invites.length + 1 } : {}) } });
  const { data: fresh } = await admin.from('shows').select('*').eq('id', show.id).single();
  return withCorrelation(NextResponse.json({ ok: true, show: fresh || show, watchOn: store.youtubeOn(show) ? 'youtube' : 'loudentify', broadcasts: (bc.broadcasts || []).map((b) => ({ id: b.id, state: b.state, channel_user_id: b.channel_user_id, last_error: b.last_error || null })), inviteToken, ...(invites ? { invites } : {}), remindersDue: offsets }), cid);
}

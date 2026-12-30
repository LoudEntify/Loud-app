// lib/pipeline/groupSeats.js — who sits where in a group show, read
// from and written to the database. The rules themselves are pure and
// live in groupShow.js; this file only fetches and stores.
//
// Seats are rows in show_slots, as a Versus guest's has always been.
// That table has row-level security on and no policy, so every read
// and write here goes through the service role, from a route that has
// already established who is asking.
import { randomUUID } from 'node:crypto';
import { GROUP_SLOTS, HOST_SLOT, isGroupShow, isSeat, decideGroupStage, decideGroupSound, stageRefusal, seatOnStage, cleanUsername } from './groupShow.js';

/**
 * The invited usernames as accounts, in the order asked.
 * @returns {{ ok:true, artists:[{id,username,display_name}] } | { ok:false, error:string }}
 */
export async function resolveInvitees(admin, names, hostId) {
  const { data, error } = await admin.from('public_profiles').select('id, role, username, display_name').in('username', names);
  if (error) return { ok: false, error: 'The artists could not be looked up. Try again.' };
  const by = new Map((data || []).filter((p) => p.role === 'artist').map((p) => [cleanUsername(p.username), p]));
  const missing = names.filter((n) => !by.has(n));
  if (missing.length) return { ok: false, error: `No artist with ${missing.length === 1 ? 'that username' : 'those usernames'}: ${missing.map((n) => `@${n}`).join(', ')}.` };
  const artists = names.map((n) => by.get(n));
  if (artists.some((a) => a.id === hostId)) return { ok: false, error: 'You are the host already. Leave yourself out of the invites.' };
  return { ok: true, artists: artists.map((a) => ({ id: a.id, username: a.username, display_name: a.display_name })) };
}

/**
 * Give each invited artist a seat (b onward) with their own single-use
 * invite, and tell them. One insert for the seats: all or none.
 */
export async function inviteToGroup(admin, { show, hostName, artists, newToken = randomUUID }) {
  const seats = artists.map((a, i) => ({ show_id: show.id, slot: GROUP_SLOTS[i + 1], invite_token: newToken(), invited_user_id: a.id, invited_username: a.username || null }));
  const { error } = await admin.from('show_slots').insert(seats);
  if (error) return { ok: false };
  // The invite itself is the seat. A notification that fails to write
  // leaves the seat waiting; the host can see who has not accepted.
  const notes = seats.map((s) => ({ user_id: s.invited_user_id, kind: 'versus_invite', body: `${hostName || 'An artist'} invited you to a group show: ${show.title}`, href: `/artist/invite/${s.invite_token}`, dedupe_key: `group_invite:${show.id}` }));
  const noted = await admin.from('notifications').upsert(notes, { onConflict: 'user_id,dedupe_key' }).then((r) => !r.error, () => false);
  return { ok: true, noted, invites: seats.map((s, i) => ({ slot: s.slot, username: artists[i].username, display_name: artists[i].display_name, token: s.invite_token })) };
}

/**
 * Every seat of a group show: the host, then each invite.
 * `accepted` is true once the artist has taken the seat.
 */
export async function seatsOfShow(admin, show) {
  const { data, error } = await admin.from('show_slots').select('slot, invited_user_id, claimed_by_user_id, invite_accepted_at').eq('show_id', show.id);
  if (error) return { error: true, seats: [] };
  const seats = [{ slot: HOST_SLOT, userId: show.artist_id, accepted: true, host: true }];
  for (const r of data || []) {
    if (!isSeat(r.slot) || r.slot === HOST_SLOT) continue;
    seats.push({ slot: r.slot, userId: r.claimed_by_user_id || r.invited_user_id || null, accepted: !!r.claimed_by_user_id, host: false });
  }
  seats.sort((x, y) => GROUP_SLOTS.indexOf(x.slot) - GROUP_SLOTS.indexOf(y.slot));
  return { seats };
}

export const takenSeats = (seats) => (seats || []).filter((s) => s.accepted).map((s) => s.slot);
/** The seat this account holds: an invite not yet accepted is not a seat. */
export const seatOfUser = (seats, userId) => (seats || []).find((s) => s.accepted && s.userId && s.userId === userId)?.slot || null;

/**
 * "Is this artist in this show, and in which seat?" For a group show
 * that is the host or anybody who accepted an invite. Solo and Versus
 * answer as they always have.
 *
 * This is deliberately NOT what the show's other routes use: they keep
 * lib/artistShow.js, where a group show belongs to its host alone, so
 * going live, ending, the look, the recording and the programme stay
 * the host's until a route is opened to guests by name.
 */
export async function loadSeatedShow(admin, showId, userId) {
  const { data: show } = await admin.from('shows').select('*').eq('id', showId).maybeSingle();
  if (!show) return { error: 'No such show.', status: 404 };
  if (!isGroupShow(show)) {
    const slot = show.artist_id === userId ? 'a' : show.artist_b_id === userId ? 'b' : null;
    return slot ? { show, slot, seats: null } : { error: 'This is not your show.', status: 403 };
  }
  const { seats, error } = await seatsOfShow(admin, show);
  if (error) return { error: 'The show could not be read. Try again.', status: 503 };
  const slot = seatOfUser(seats, userId);
  if (!slot) return { error: 'You are not in this show.', status: 403 };
  return { show, slot, seats };
}

/** The seats with the names a screen shows. Never an invite token. */
export async function seatsForScreen(admin, { show, seats, me }) {
  const ids = [...new Set(seats.map((s) => s.userId).filter(Boolean))];
  const { data } = ids.length ? await admin.from('public_profiles').select('id, username, display_name, avatar_url').in('id', ids) : { data: [] };
  const by = new Map((data || []).map((p) => [p.id, p]));
  const onStage = seatOnStage(show.versus_view);
  return seats.map((s) => {
    const p = by.get(s.userId) || null;
    return { slot: s.slot, host: s.host, accepted: s.accepted, me: !!me && s.userId === me, onStage: s.slot === onStage, name: p?.display_name || p?.username || null, username: p?.username || null, avatar_url: p?.avatar_url || null };
  });
}

/**
 * Change who is on stage, or call everybody back to talk.
 * @returns {{ ok:true, view, changed:boolean, noop? } | { ok:false, status, error, reason }}
 */
export async function changeGroupStage(admin, { show, seats, by, action, target }) {
  if (show.cancelled_at || show.actual_ended_at) return { ok: false, status: 409, reason: 'show_over', error: 'This show is over.' };
  const d = decideGroupStage({ currentView: show.versus_view, by, action, target, taken: takenSeats(seats) });
  if (d.kind === 'refused') return { ok: false, status: d.reason === 'host_only' || d.reason === 'not_in_show' ? 403 : 409, reason: d.reason, error: stageRefusal(d.reason) };
  if (d.kind !== 'set_view') return { ok: true, view: show.versus_view, changed: false, noop: d.reason };
  // Whoever is on stage next starts with only their own sound going out:
  // the host's "everybody heard" belongs to the performance it was pressed in.
  const { error } = await admin.from('shows').update({ versus_view: d.view, stage_sound: 'performer' }).eq('id', show.id);
  if (error) return { ok: false, status: 503, reason: 'not_saved', error: 'That could not be saved. Try again.' };
  return { ok: true, view: d.view, sound: 'performer', changed: true };
}

/**
 * The host opens everybody's sound during a performance, or closes it.
 * @returns {{ ok:true, sound, changed:boolean, noop? } | { ok:false, status, error, reason }}
 */
export async function changeGroupSound(admin, { show, seats, by, want }) {
  if (show.cancelled_at || show.actual_ended_at) return { ok: false, status: 409, reason: 'show_over', error: 'This show is over.' };
  const current = show.stage_sound || 'performer';
  const d = decideGroupSound({ by, view: show.versus_view, current, want, taken: takenSeats(seats) });
  if (d.kind === 'refused') return { ok: false, status: d.reason === 'nobody_performing' ? 409 : 403, reason: d.reason, error: stageRefusal(d.reason) };
  if (d.kind !== 'set_sound') return { ok: true, sound: current, changed: false, noop: d.reason };
  const { error } = await admin.from('shows').update({ stage_sound: d.sound }).eq('id', show.id);
  if (error) return { ok: false, status: 503, reason: 'not_saved', error: 'That could not be saved. Try again.' };
  return { ok: true, sound: d.sound, changed: true };
}

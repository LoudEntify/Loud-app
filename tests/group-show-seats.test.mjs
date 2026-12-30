// Group shows, piece 2: booking one with its invites, taking a seat,
// and changing the stage (lib/pipeline/groupSeats.js, the booking rules
// in lib/schedule.js, the routes that call them).
//
// Korey, 7 Dec: up to ten artists; "a button for performing with a
// sub-option to choose the performer, and another for talking".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanInvitees, groupShowsOn } from '../lib/pipeline/groupShow.js';
import { validateBooking } from '../lib/schedule.js';
import { resolveInvitees, inviteToGroup, seatsOfShow, takenSeats, seatOfUser, loadSeatedShow, seatsForScreen, changeGroupStage, changeGroupSound } from '../lib/pipeline/groupSeats.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

// A small stand-in for the service-role client: tables are arrays, and
// only the calls these functions make are answered.
function fakeAdmin(tables, { fail = {} } = {}) {
  const log = [];
  const from = (name) => {
    const rows = () => (tables[name] ||= []);
    const q = { filters: [], op: 'select', payload: null };
    const match = (r) => q.filters.every(([k, col, v]) => (k === 'eq' ? r[col] === v : k === 'neq' ? r[col] !== v : v.includes(r[col])));
    const run = () => {
      log.push({ table: name, op: q.op, payload: q.payload, filters: q.filters });
      if (fail[`${name}.${q.op}`]) return { data: null, error: { message: 'refused' } };
      if (q.op === 'select') return { data: rows().filter(match).map((r) => ({ ...r })), error: null };
      if (q.op === 'insert') {
        const add = Array.isArray(q.payload) ? q.payload : [q.payload];
        if (name === 'show_slots' && add.some((n) => rows().some((r) => r.show_id === n.show_id && r.slot === n.slot))) return { data: null, error: { code: '23505' } };
        rows().push(...add.map((r) => ({ ...r }))); return { data: null, error: null };
      }
      if (q.op === 'upsert') { rows().push(...(Array.isArray(q.payload) ? q.payload : [q.payload]).map((r) => ({ ...r }))); return { data: null, error: null }; }
      if (q.op === 'update') { for (const r of rows().filter(match)) Object.assign(r, q.payload); return { data: null, error: null }; }
      return { data: null, error: null };
    };
    const api = {
      select: () => api, order: () => api, limit: () => api,
      eq: (c, v) => { q.filters.push(['eq', c, v]); return api; },
      neq: (c, v) => { q.filters.push(['neq', c, v]); return api; },
      in: (c, v) => { q.filters.push(['in', c, v]); return api; },
      insert: (p) => { q.op = 'insert'; q.payload = p; return api; },
      upsert: (p) => { q.op = 'upsert'; q.payload = p; return api; },
      update: (p) => { q.op = 'update'; q.payload = p; return api; },
      maybeSingle: async () => { const r = run(); return { data: r.data?.[0] || null, error: r.error }; },
      then: (ok, no) => Promise.resolve(run()).then(ok, no),
    };
    return api;
  };
  return { from, log, tables };
}

const HOST = 'u-host';
const people = () => [
  { id: HOST, role: 'artist', username: 'factz', display_name: 'Factz', avatar_url: null },
  { id: 'u-ada', role: 'artist', username: 'ada', display_name: 'Ada', avatar_url: 'https://x/ada.jpg' },
  { id: 'u-tobi', role: 'artist', username: 'tobi', display_name: 'Tobi', avatar_url: null },
  { id: 'u-mina', role: 'artist', username: 'mina', display_name: 'Mina', avatar_url: null },
  { id: 'u-fan', role: 'viewer', username: 'sam', display_name: 'Sam', avatar_url: null },
];
const SHOW = { id: 's1', title: 'Launch night', artist_id: HOST, artist_b_id: null, performance_mode: 'group', versus_view: 'conversation', cancelled_at: null, actual_ended_at: null };
function booked({ accepted = ['b', 'c'] } = {}) {
  const admin = fakeAdmin({ public_profiles: people(), shows: [{ ...SHOW }], show_slots: [
    { show_id: 's1', slot: 'b', invite_token: 't-b', invited_user_id: 'u-ada', claimed_by_user_id: accepted.includes('b') ? 'u-ada' : null },
    { show_id: 's1', slot: 'c', invite_token: 't-c', invited_user_id: 'u-tobi', claimed_by_user_id: accepted.includes('c') ? 'u-tobi' : null },
    { show_id: 's1', slot: 'd', invite_token: 't-d', invited_user_id: 'u-mina', claimed_by_user_id: accepted.includes('d') ? 'u-mina' : null },
    { show_id: 'other', slot: 'b', invite_token: 't-x', invited_user_id: 'u-mina', claimed_by_user_id: 'u-mina' },
  ] });
  return admin;
}

test('the invited: usernames tidied, each once, two to nine of them', () => {
  assert.deepEqual(cleanInvitees([' @Ada ', 'tobi', 'ADA', '', null, 7, '@@mina']), { ok: true, names: ['ada', 'tobi', 'mina'] });
  assert.equal(cleanInvitees(['ada']).ok, false, 'one other artist is a Versus');
  assert.match(cleanInvitees(['ada']).error, /at least two other artists/);
  assert.equal(cleanInvitees(undefined).ok, false);
  assert.equal(cleanInvitees('ada,tobi').ok, false, 'a list, not a string');
  assert.equal(cleanInvitees(Array.from({ length: 9 }, (_, i) => `a${i}`)).ok, true, 'nine guests and the host is ten');
  assert.match(cleanInvitees(Array.from({ length: 10 }, (_, i) => `a${i}`)).error, /up to nine/);
});

test('booking: group is a third kind of show, and solo and Versus are judged as before', () => {
  const soon = new Date(Date.now() + 3 * 3600_000).toISOString();
  const base = { startAt: soon, minutes: 60, title: 'Launch night' };
  const g = validateBooking({ ...base, mode: 'group', invitees: ['@ada', 'tobi'] });
  assert.equal(g.ok, true);
  assert.deepEqual([g.values.mode, g.values.invitees], ['group', ['ada', 'tobi']]);
  assert.match(validateBooking({ ...base, mode: 'group', invitees: ['ada'] }).errors.invitees, /at least two/);
  assert.match(validateBooking({ ...base, mode: 'group' }).errors.invitees, /at least two/);
  const solo = validateBooking({ ...base, mode: 'solo', invitees: ['ada', 'tobi'] });
  assert.deepEqual([solo.ok, solo.values.invitees], [true, null], 'a solo show ignores a list of invites');
  assert.equal(validateBooking({ ...base, mode: 'versus' }).errors.invitee, 'Pick the artist to invite.');
  assert.equal(validateBooking({ ...base, mode: 'versus', inviteeUsername: 'ada' }).ok, true);
  assert.equal(validateBooking({ ...base, mode: 'choir' }).errors.mode, 'Solo, Versus or Group.');
});

test('group shows can be switched off: on while we build, off on production unless named', () => {
  assert.equal(groupShowsOn({ VERCEL_ENV: 'preview' }), true);
  assert.equal(groupShowsOn({}), true, 'a local stack and the tests');
  assert.equal(groupShowsOn({ VERCEL_ENV: 'production' }), false);
  assert.equal(groupShowsOn({ VERCEL_ENV: 'production', LOUD_GROUP_SHOWS: 'on' }), true);
  assert.equal(groupShowsOn({ VERCEL_ENV: 'preview', LOUD_GROUP_SHOWS: 'off' }), false);
  assert.equal(groupShowsOn({ VERCEL_ENV: 'production', LOUD_GROUP_SHOWS: 'yes please' }), false, 'only the word on');
  const route = read('app/api/artist/shows/route.js');
  assert.ok(route.indexOf('groupShowsOn(process.env)') < route.indexOf("from('shows').insert(row)"), 'asked before anything is written');
  assert.ok(route.indexOf('resolveInvitees(') < route.indexOf("from('shows').insert(row)"), 'and every invited artist is found before anything is written');
});

test('the invited are looked up: all found, all artists, none of them the host, or nothing is booked', async () => {
  const admin = fakeAdmin({ public_profiles: people() });
  assert.deepEqual(await resolveInvitees(admin, ['tobi', 'ada'], HOST), { ok: true, artists: [{ id: 'u-tobi', username: 'tobi', display_name: 'Tobi' }, { id: 'u-ada', username: 'ada', display_name: 'Ada' }] }, 'in the order asked');
  assert.deepEqual(await resolveInvitees(admin, ['ada', 'nobody'], HOST), { ok: false, error: 'No artist with that username: @nobody.' });
  assert.deepEqual(await resolveInvitees(admin, ['zed', 'ada', 'sam'], HOST), { ok: false, error: 'No artist with those usernames: @zed, @sam.' }, 'a viewer is not an artist');
  assert.match((await resolveInvitees(admin, ['ada', 'factz'], HOST)).error, /You are the host already/);
  assert.equal((await resolveInvitees(fakeAdmin({}, { fail: { 'public_profiles.select': true } }), ['ada', 'tobi'], HOST)).ok, false);
});

test('each invited artist gets a seat, b onward, with their own invite and a notification', async () => {
  const admin = fakeAdmin({});
  let n = 0;
  const r = await inviteToGroup(admin, { show: SHOW, hostName: 'Factz', artists: [{ id: 'u-ada', username: 'ada', display_name: 'Ada' }, { id: 'u-tobi', username: 'tobi', display_name: 'Tobi' }], newToken: () => `tok-${++n}` });
  assert.deepEqual(r, { ok: true, noted: true, invites: [{ slot: 'b', username: 'ada', display_name: 'Ada', token: 'tok-1' }, { slot: 'c', username: 'tobi', display_name: 'Tobi', token: 'tok-2' }] });
  assert.deepEqual(admin.tables.show_slots, [
    { show_id: 's1', slot: 'b', invite_token: 'tok-1', invited_user_id: 'u-ada', invited_username: 'ada' },
    { show_id: 's1', slot: 'c', invite_token: 'tok-2', invited_user_id: 'u-tobi', invited_username: 'tobi' },
  ], 'nobody is seated until they accept');
  assert.equal(admin.log.filter((l) => l.table === 'show_slots' && l.op === 'insert').length, 1, 'one write for all the seats: all or none');
  assert.deepEqual(admin.tables.notifications.map((x) => [x.user_id, x.kind, x.body, x.href, x.dedupe_key]), [
    ['u-ada', 'versus_invite', 'Factz invited you to a group show: Launch night', '/artist/invite/tok-1', 'group_invite:s1'],
    ['u-tobi', 'versus_invite', 'Factz invited you to a group show: Launch night', '/artist/invite/tok-2', 'group_invite:s1'],
  ]);
  // The notification kind is one the database already allows.
  assert.ok(/'versus_invite'/.test(read('supabase/migrations/20260818003300_mvp3_notifications_versus_invite.sql')));
  assert.deepEqual(await inviteToGroup(fakeAdmin({}, { fail: { 'show_slots.insert': true } }), { show: SHOW, hostName: 'Factz', artists: [{ id: 'u-ada', username: 'ada' }] }), { ok: false });
  const quiet = await inviteToGroup(fakeAdmin({}, { fail: { 'notifications.upsert': true } }), { show: SHOW, hostName: 'Factz', artists: [{ id: 'u-ada', username: 'ada' }], newToken: () => 't' });
  assert.deepEqual([quiet.ok, quiet.noted], [true, false], 'a notification that fails does not unbook the seat');
  const route = read('app/api/artist/shows/route.js');
  assert.match(route, /if \(!seated\.ok\) \{\s*await admin\.from\('shows'\)\.delete\(\)\.eq\('id', show\.id\);/, 'seats that cannot be written take the show back');
});

test('who is in the show: the host, and each artist once they have accepted', async () => {
  const admin = booked({ accepted: ['b'] });
  const { seats } = await seatsOfShow(admin, SHOW);
  assert.deepEqual(seats, [
    { slot: 'a', userId: HOST, accepted: true, host: true },
    { slot: 'b', userId: 'u-ada', accepted: true, host: false },
    { slot: 'c', userId: 'u-tobi', accepted: false, host: false },
    { slot: 'd', userId: 'u-mina', accepted: false, host: false },
  ]);
  assert.deepEqual(takenSeats(seats), ['a', 'b']);
  assert.deepEqual([seatOfUser(seats, HOST), seatOfUser(seats, 'u-ada'), seatOfUser(seats, 'u-tobi'), seatOfUser(seats, 'u-fan'), seatOfUser(seats, null)], ['a', 'b', null, null, null], 'an invite not yet accepted is not a seat');
  assert.deepEqual((await loadSeatedShow(admin, 's1', 'u-ada')).slot, 'b');
  assert.deepEqual((await loadSeatedShow(admin, 's1', HOST)).slot, 'a');
  assert.deepEqual(await loadSeatedShow(admin, 's1', 'u-tobi'), { error: 'You are not in this show.', status: 403 });
  assert.deepEqual(await loadSeatedShow(admin, 's1', 'u-mina'), { error: 'You are not in this show.', status: 403 }, 'a seat in another show is not a seat in this one');
  assert.deepEqual(await loadSeatedShow(admin, 'nope', HOST), { error: 'No such show.', status: 404 });
  assert.deepEqual(await loadSeatedShow(fakeAdmin({ shows: [{ ...SHOW }] }, { fail: { 'show_slots.select': true } }), 's1', HOST), { error: 'The show could not be read. Try again.', status: 503 }, 'a failed read is not "you are not in it"');
  // Solo and Versus answer as they always have.
  const v = fakeAdmin({ shows: [{ id: 'v1', performance_mode: 'versus', artist_id: HOST, artist_b_id: 'u-ada' }] });
  assert.deepEqual([(await loadSeatedShow(v, 'v1', HOST)).slot, (await loadSeatedShow(v, 'v1', 'u-ada')).slot, (await loadSeatedShow(v, 'v1', 'u-tobi')).status], ['a', 'b', 403]);
});

test('what a screen is given: names and who is on stage, and never an invite', async () => {
  const admin = booked({ accepted: ['b'] });
  const { seats } = await seatsOfShow(admin, SHOW);
  const forAda = await seatsForScreen(admin, { show: { ...SHOW, versus_view: 'b_performing' }, seats, me: 'u-ada' });
  assert.deepEqual(forAda[1], { slot: 'b', host: false, accepted: true, me: true, onStage: true, name: 'Ada', username: 'ada', avatar_url: 'https://x/ada.jpg' });
  assert.deepEqual(forAda.map((s) => [s.slot, s.name, s.accepted, s.me, s.onStage]), [['a', 'Factz', true, false, false], ['b', 'Ada', true, true, true], ['c', 'Tobi', false, false, false], ['d', 'Mina', false, false, false]]);
  assert.ok(!JSON.stringify(forAda).includes('t-'), 'no invite token');
  assert.ok(!JSON.stringify(forAda).includes('u-'), 'no account id');
  const stage = read('app/api/artist/shows/[id]/stage/route.js');
  assert.ok(!/invite_token/.test(stage) && !/invite_token/.test(read('lib/pipeline/groupSeats.js').split('export async function seatsOfShow')[1]), 'the seats are never read with their tokens');
});

test('the stage: the host puts an artist on, the artist can step off, a guest can do neither for anybody else', async () => {
  const admin = booked({ accepted: ['b', 'c'] });
  const { seats } = await seatsOfShow(admin, SHOW);
  const show = () => admin.tables.shows[0];
  assert.deepEqual(await changeGroupStage(admin, { show: show(), seats, by: 'a', action: 'perform', target: 'c' }), { ok: true, view: 'c_performing', sound: 'performer', changed: true });
  assert.equal(show().versus_view, 'c_performing');
  assert.deepEqual(await changeGroupStage(admin, { show: show(), seats, by: 'b', action: 'talk' }), { ok: false, status: 403, reason: 'host_only', error: 'The host chooses who performs.' });
  assert.deepEqual(await changeGroupStage(admin, { show: show(), seats, by: 'b', action: 'perform', target: 'b' }), { ok: false, status: 403, reason: 'host_only', error: 'The host chooses who performs.' });
  assert.equal(show().versus_view, 'c_performing', 'a refusal writes nothing');
  assert.deepEqual(await changeGroupStage(admin, { show: show(), seats, by: 'c', action: 'talk' }), { ok: true, view: 'conversation', sound: 'performer', changed: true }, 'the artist on stage ends their own turn');
  assert.deepEqual(await changeGroupStage(admin, { show: show(), seats, by: 'a', action: 'perform', target: 'd' }), { ok: false, status: 409, reason: 'seat_empty', error: 'Nobody has taken that seat yet.' }, 'Mina has not accepted');
  assert.deepEqual(await changeGroupStage(admin, { show: show(), seats, by: 'a', action: 'talk' }), { ok: true, view: 'conversation', changed: false, noop: 'already_talking' });
  const writes = admin.log.filter((l) => l.table === 'shows' && l.op === 'update');
  assert.equal(writes.length, 2, 'only real changes are written');
  for (const over of [{ actual_ended_at: '2027-01-30T21:00:00Z' }, { cancelled_at: '2027-01-29T10:00:00Z' }]) {
    assert.deepEqual(await changeGroupStage(admin, { show: { ...show(), ...over }, seats, by: 'a', action: 'perform', target: 'b' }), { ok: false, status: 409, reason: 'show_over', error: 'This show is over.' });
  }
  const broken = fakeAdmin({ shows: [{ ...SHOW }] }, { fail: { 'shows.update': true } });
  assert.deepEqual(await changeGroupStage(broken, { show: SHOW, seats, by: 'a', action: 'perform', target: 'b' }), { ok: false, status: 503, reason: 'not_saved', error: 'That could not be saved. Try again.' });
});

test('sound while one performs: only the performer, unless the host opens it; every new performance starts closed', async () => {
  // Korey, 30 Dec: "no other user's audio should come up. However host should have control to overturn."
  const admin = booked({ accepted: ['b', 'c'] });
  const { seats } = await seatsOfShow(admin, SHOW);
  const show = () => admin.tables.shows[0];
  assert.deepEqual(await changeGroupSound(admin, { show: show(), seats, by: 'a', want: 'everyone' }), { ok: false, status: 409, reason: 'nobody_performing', error: 'Everybody is already heard while you talk.' });
  await changeGroupStage(admin, { show: show(), seats, by: 'a', action: 'perform', target: 'c' });
  assert.equal(show().stage_sound, 'performer');
  for (const by of ['b', 'c']) assert.deepEqual(await changeGroupSound(admin, { show: show(), seats, by, want: 'everyone' }), { ok: false, status: 403, reason: 'host_only_sound', error: 'Only the host can open everybody\'s sound.' }, 'not a guest, and not the performer');
  assert.deepEqual(await changeGroupSound(admin, { show: show(), seats, by: 'd', want: 'everyone' }), { ok: false, status: 403, reason: 'not_in_show', error: 'You are not in this show.' });
  assert.equal(show().stage_sound, 'performer', 'a refusal writes nothing');
  assert.deepEqual(await changeGroupSound(admin, { show: show(), seats, by: 'a', want: 'everyone' }), { ok: true, sound: 'everyone', changed: true });
  assert.equal(show().stage_sound, 'everyone');
  assert.deepEqual(await changeGroupSound(admin, { show: show(), seats, by: 'a', want: 'everyone' }), { ok: true, sound: 'everyone', changed: false, noop: 'already_set' });
  assert.deepEqual(await changeGroupSound(admin, { show: show(), seats, by: 'a', want: 'loud' }), { ok: true, sound: 'everyone', changed: false, noop: 'unknown_sound' });
  // The next performer starts with only their own sound, whatever the last one had.
  await changeGroupStage(admin, { show: show(), seats, by: 'a', action: 'perform', target: 'b' });
  assert.deepEqual([show().versus_view, show().stage_sound], ['b_performing', 'performer']);
  await changeGroupSound(admin, { show: show(), seats, by: 'a', want: 'everyone' });
  await changeGroupStage(admin, { show: show(), seats, by: 'b', action: 'talk' });
  assert.deepEqual([show().versus_view, show().stage_sound], ['conversation', 'performer'], 'and so does going back to talk');
  assert.deepEqual(await changeGroupSound(admin, { show: { ...show(), versus_view: 'b_performing', actual_ended_at: '2027-01-30T21:00:00Z' }, seats, by: 'a', want: 'everyone' }), { ok: false, status: 409, reason: 'show_over', error: 'This show is over.' });
  const route = read('app/api/artist/shows/[id]/stage/route.js');
  assert.match(route, /if \(body\.action === 'sound'\) \{\s*const r = await changeGroupSound\(admin, \{ show, seats, by: slot, want: body\.sound \}\);/, 'the seat comes from the session');
  assert.match(route, /action: 'show\.group_sound_changed'/, 'audited');
  // Every writer of the room's note carries it, or a heartbeat would close what the host opened.
  for (const r of ['tick', 'program', 'look']) assert.match(read(`app/api/artist/shows/[id]/${r}/route.js`), /stageSound: show\.stage_sound \|\| null/, r);
});

test('the routes: a seat is the door to the stage; everything else about a group show stays the host\'s', () => {
  const stage = read('app/api/artist/shows/[id]/stage/route.js');
  assert.ok(stage.indexOf('verifyArtistAuth(request)') < stage.indexOf('loadSeatedShow(') && stage.indexOf('loadSeatedShow(') < stage.indexOf('changeGroupStage('), 'who, then their seat, then the change');
  assert.match(stage, /if \(r\.changed\) await recordAuditEvent\(/, 'every change is audited');
  assert.match(stage, /by: slot,/, 'the seat comes from the session, never from the request');
  assert.ok(!/body\.(by|slot|userId)/.test(stage));
  // Going live, ending, the look, the recording and the programme still
  // ask lib/artistShow.js, which knows only the host of a group show.
  const owned = read('lib/artistShow.js');
  assert.ok(!/show_slots|groupSeats/.test(owned));
  for (const r of ['go-live', 'end', 'look', 'recording', 'program', 'tick']) assert.match(read(`app/api/artist/shows/[id]/${r}/route.js`), /loadOwnedShow\(/, r);
  // Accepting: the seat the invite is for, and a group show is not a pair.
  const accept = read('app/api/artist/invite/accept/route.js');
  assert.match(accept, /\.eq\('show_id', slot\.show_id\)\.eq\('slot', slot\.slot\)/);
  assert.ok(!/\.eq\('slot', 'b'\)/.test(accept));
  assert.ok(accept.indexOf('if (group) {') < accept.indexOf("update({ artist_b_id: auth.user.id })"), 'artist_b_id is set for a Versus only');
  assert.match(accept, /invited_user_id !== auth\.user\.id\) return/, 'still only the invited artist');
});

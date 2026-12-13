// Viewers watching on Loudentify with YouTube switched off but kept
// (Korey, 1 Dec, point 14), and nobody losing the show to a dropped
// connection.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  OWN_DELIVERY, youtubeDeliveryOn, deliveryForNewShow, viewerDelivery, usesYouTube, rejoinVerdict,
} from '../lib/delivery.js';
import {
  roleOfIdentity, slotOfIdentity, parseRoomState, roomStateFor, onAirCamera, isPerformerIdentity, rolesInRoom, roleInRoom,
  reconnectDelayMs, livePositionMs, viewerIdentity, createLiveLink, stageFor,
} from '../lib/player/liveRoomRules.js';
import { DELIVERY_KINDS } from '../lib/player/PlayerSource.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { goLive, deliveryTick } from '../lib/pipeline/lifecycle.js';
import { FakeEgress } from '../lib/pipeline/egress.js';
import { MockYouTubeApi } from '../lib/youtube/api.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('YouTube is off for viewers unless it is switched on by name', () => {
  assert.equal(youtubeDeliveryOn({}), false);
  assert.equal(youtubeDeliveryOn({ LOUD_VIEWER_DELIVERY: 'loudentify' }), false);
  assert.equal(youtubeDeliveryOn({ LOUD_VIEWER_DELIVERY: 'youtube' }), true);
  assert.equal(youtubeDeliveryOn({ LOUD_VIEWER_DELIVERY: 'YouTube' }), true);
  assert.equal(OWN_DELIVERY, 'loudentify-live');
  assert.ok(DELIVERY_KINDS.includes(OWN_DELIVERY));
  // A new show: on Loudentify wherever there is a room to watch it in.
  assert.equal(deliveryForNewShow({ env: {}, youtubeReady: true }), OWN_DELIVERY);
  assert.equal(deliveryForNewShow({ env: { LOUD_VIEWER_DELIVERY: 'youtube' }, youtubeReady: true }), 'youtube');
  assert.equal(deliveryForNewShow({ env: { LOUD_VIEWER_DELIVERY: 'youtube', LIVEKIT_URL: 'wss://x' }, youtubeReady: false }), OWN_DELIVERY, 'asked for YouTube where YouTube is not set up');
  assert.equal(deliveryForNewShow({ env: {}, youtubeReady: false }), 'fixture', 'a test environment with nothing to play');
  assert.equal(deliveryForNewShow({ env: {}, youtubeReady: true, override: 'fixture' }), 'fixture');
});

test('a show booked for YouTube before the switch is still watched on Loudentify', () => {
  assert.equal(viewerDelivery('youtube', {}), OWN_DELIVERY);
  assert.equal(viewerDelivery('youtube', { LOUD_VIEWER_DELIVERY: 'youtube' }), 'youtube');
  assert.equal(viewerDelivery('fixture', {}), 'fixture');
  assert.equal(viewerDelivery(OWN_DELIVERY, { LOUD_VIEWER_DELIVERY: 'youtube' }), OWN_DELIVERY);
  assert.equal(viewerDelivery(null, {}), OWN_DELIVERY);
  assert.equal(usesYouTube({ delivery: 'youtube' }, {}), false);
  assert.equal(usesYouTube({ delivery: 'youtube' }, { LOUD_VIEWER_DELIVERY: 'youtube' }), true);
  assert.equal(usesYouTube({ delivery: OWN_DELIVERY }, { LOUD_VIEWER_DELIVERY: 'youtube' }), false);
});

test('YouTube is decoupled, not deleted', () => {
  // The YouTube player, the broadcast code and the consent screen are all still here.
  assert.match(read('lib/player/PlayerSource.js'), /createYouTubeSource/);
  assert.match(read('native/src/player/PlayerSource.js'), /YouTubeSource/);
  assert.match(read('lib/pipeline/lifecycle.js'), /createBroadcast|broadcast/);
});

test('who is who in the room', () => {
  assert.equal(roleOfIdentity('contestant-a-123'), 'main');
  assert.equal(roleOfIdentity('camfeed-a-close-9'), 'close');
  assert.equal(roleOfIdentity('camfeed-b-wide-9'), 'main');
  assert.equal(roleOfIdentity('viewer-x-1'), null);
  assert.equal(slotOfIdentity('camfeed-b-side-1'), 'b');
  assert.equal(slotOfIdentity('viewer-x-1'), null);
  assert.equal(isPerformerIdentity('contestant-a-1'), true);
  assert.equal(isPerformerIdentity('camfeed-a-close-1'), false, 'a camera on a stand is never heard');
  assert.equal(isPerformerIdentity('viewer-a-1'), false);
});

test('the room note says which camera is on air, and anything unreadable is the main camera', () => {
  // The note has carried the whole programme since 2 Dec (lib/program.js);
  // the camera and the Versus view are where they always were.
  const two = (m) => { const s = parseRoomState(m); return { cut: s.cut, versusView: s.versusView }; };
  assert.deepEqual(two(roomStateFor({ cut: 'close', versusView: 'split' })), { cut: 'close', versusView: 'split' });
  assert.deepEqual(two(''), { cut: 'main', versusView: null });
  assert.deepEqual(two('{not json'), { cut: 'main', versusView: null });
  assert.deepEqual(two(undefined), { cut: 'main', versusView: null });
  assert.deepEqual(two(JSON.stringify({ cut: 7 })), { cut: 'main', versusView: null });
  // A note written by the server before 2 Dec still reads.
  assert.deepEqual(two('{"cut":"side","versusView":null}'), { cut: 'side', versusView: null });
});

test('a phone added as Main is the main camera, and the artist\'s own device moves to a cut nobody holds', () => {
  const own = { identity: 'contestant-a-1' };
  const wide = { identity: 'camfeed-a-wide-2' };
  const close = { identity: 'camfeed-a-close-3' };
  const side = { identity: 'camfeed-a-side-4' };
  const role = (list, c) => rolesInRoom(list).get(c.identity);
  // no paired Main: nothing changes
  assert.equal(role([own, close], own), 'main');
  assert.equal(role([own, close], close), 'close');
  // a paired Main: it is Main whatever order the room lists them in, and the own device is Side
  for (const list of [[own, wide], [wide, own]]) {
    assert.equal(role(list, wide), 'main');
    assert.equal(role(list, own), 'side');
    assert.equal(onAirCamera(list, { cut: 'main', slot: 'a' }), wide);
    assert.equal(onAirCamera(list, { cut: 'side', slot: 'a' }), own);
    assert.equal(onAirCamera(list, { cut: 'close', slot: 'a' }), wide, 'no close camera: back to Main, which is the phone');
  }
  // Side is held by a phone too: the own device is Close
  assert.equal(role([own, wide, side], own), 'close');
  assert.equal(onAirCamera([own, wide, side], { cut: 'close', slot: 'a' }), own);
  assert.equal(onAirCamera([own, wide, side], { cut: 'side', slot: 'a' }), side);
  // phones hold all three: the own device is the spare, never cut to, still the last resort
  assert.equal(role([own, wide, close, side], own), 'spare');
  assert.equal(onAirCamera([own, wide, close, side], { cut: 'close', slot: 'a' }), close);
  assert.equal(onAirCamera([own], { cut: 'main', slot: 'a' }), own);
  // the Main phone drops mid-show: the own device is Main again at once
  assert.equal(role([own, side], own), 'main');
  // Versus: one artist's Main phone does not move the other artist's device
  const theirs = { identity: 'contestant-b-9' };
  assert.equal(role([own, wide, theirs], theirs), 'main');
  assert.equal(role([own, wide, theirs], own), 'side');
  assert.equal(roleInRoom('contestant-a-1', [own, wide]), 'side');
  assert.equal(roleInRoom('viewer-x', [own, wide]), null);
  assert.equal(rolesInRoom(null).size, 0);
  // every screen that draws the show uses the one rule
  assert.match(read('lib/player/feedSession.js'), /rolesInRoom\(inRoom\)/);
  assert.match(read('components/ProgramFeedPage.jsx'), /rolesInRoom\(cameras\)/);
  assert.match(read('native/src/ui/Stage.js'), /const roles = rolesInRoom\(out\);/);
  assert.match(read('components/artist/StudioBoard.jsx'), /rolesInRoom\(cameras\)/);
});

test('a camera going away never leaves an empty screen', () => {
  const main = { identity: 'contestant-a-1' };
  const close = { identity: 'camfeed-a-close-2' };
  const other = { identity: 'contestant-b-3' };
  assert.equal(onAirCamera([main, close], { cut: 'close', slot: 'a' }), close);
  assert.equal(onAirCamera([main], { cut: 'close', slot: 'a' }), main, 'the close camera dropped: back to the main camera');
  assert.equal(onAirCamera([close], { cut: 'main', slot: 'a' }), close, 'the main camera dropped: any camera on that side');
  assert.equal(onAirCamera([other], { cut: 'main', slot: 'a' }), other, 'nothing on that side: any picture at all');
  assert.equal(onAirCamera([main, other], { cut: 'main', slot: 'b' }), other);
  assert.equal(onAirCamera([], { cut: 'main' }), null);
  assert.equal(onAirCamera(null), null);
});

test('reconnecting is quick at first and never waits longer than eight seconds', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 50].map(reconnectDelayMs), [500, 1000, 2000, 4000, 8000, 8000, 8000]);
  assert.equal(reconnectDelayMs(-3), 500);
  assert.equal(reconnectDelayMs('x'), 500);
});

test('where a viewer is in the show comes from when it started', () => {
  const started = '2026-12-01T20:00:00.000Z';
  assert.equal(livePositionMs({ actual_started_at: started }, Date.parse(started) + 61_000), 61_000);
  assert.equal(livePositionMs({ actual_started_at: started }, Date.parse(started) - 5), 0);
  assert.equal(livePositionMs({}, 5), 0);
});

test('a viewer name in the room is unlike anyone else and never looks like a performer', () => {
  const a = viewerIdentity('1234-abcd'); const b = viewerIdentity('1234-abcd');
  assert.notEqual(a, b);
  assert.match(a, /^viewer-1234abcd-[a-z0-9]+$/);
  assert.equal(isPerformerIdentity(a), false);
  assert.equal(roleOfIdentity(a), null);
});

// A hand-wound clock, so the test decides when time passes.
function fakeTimers() {
  let next = 1; const waiting = new Map();
  return {
    set: (fn, ms) => { const id = next++; waiting.set(id, { fn, ms }); return id; },
    clear: (id) => { waiting.delete(id); },
    waits: () => [...waiting.values()].map((w) => w.ms),
    fire: () => { const [id, w] = [...waiting.entries()][0] || []; if (id == null) return false; waiting.delete(id); w.fn(); return true; },
  };
}
const settle = () => new Promise((r) => setImmediate(r));

test('a viewer whose connection drops is put back, again and again, without being asked', async () => {
  const timers = fakeTimers();
  const states = [];
  const conns = [];
  let failNext = 0;
  const link = createLiveLink({
    timers,
    onState: (s, d) => states.push(d?.waitMs != null ? `${s}:${d.waitMs}` : s),
    connect: async () => {
      if (failNext > 0) { failNext -= 1; throw new Error('no signal'); }
      const c = { closed: false, drop: null, onClosed(fn) { this.drop = fn; }, async close() { this.closed = true; } };
      conns.push(c);
      return c;
    },
  });

  link.start();
  await settle();
  assert.deepEqual(states, ['connecting', 'live']);

  // It drops for good. Nobody presses anything.
  failNext = 3;
  conns[0].drop('signal lost');
  assert.equal(link.state(), 'reconnecting');
  assert.deepEqual(timers.waits(), [500]);
  timers.fire(); await settle();
  timers.fire(); await settle();
  timers.fire(); await settle();
  assert.deepEqual(timers.waits(), [4000], 'three failures: half a second, one, two, then four');
  timers.fire(); await settle();
  assert.equal(link.state(), 'live');
  assert.equal(conns.length, 2);

  // After being put back, the next drop starts quick again.
  conns[1].drop();
  assert.deepEqual(timers.waits(), [500]);

  // It never gives up, however long it takes.
  failNext = 40;
  for (let i = 0; i < 40; i += 1) { timers.fire(); await settle(); }
  assert.equal(link.state(), 'reconnecting');
  assert.deepEqual(timers.waits(), [8000]);
  timers.fire(); await settle();
  assert.equal(link.state(), 'live');

  await link.stop();
  assert.equal(link.state(), 'stopped');
  assert.equal(conns[2].closed, true);
  assert.deepEqual(timers.waits(), [], 'stopping leaves no timer behind');
});

test('coming back to the app tries at once, and never opens two connections', async () => {
  const timers = fakeTimers();
  let opens = 0; let release = null; let fail = true;
  const link = createLiveLink({
    timers,
    connect: () => { opens += 1; if (fail) return Promise.reject(new Error('no signal')); return new Promise((r) => { release = () => r({ onClosed() {}, async close() {} }); }); },
  });
  link.start(); await settle();
  assert.equal(link.state(), 'reconnecting');
  assert.equal(opens, 1);

  fail = false;
  link.retryNow();                 // the app came back to the front
  assert.deepEqual(timers.waits(), [], 'the wait was cut short');
  link.retryNow(); link.retryNow();  // and again while that try is under way
  await settle();
  assert.equal(opens, 2, 'one try, not three');
  release(); await settle();
  assert.equal(link.state(), 'live');
  link.retryNow();
  assert.equal(opens, 2, 'nothing to hurry once it is live');
  await link.stop();
});

test('leaving while a connection is still opening closes it rather than leaving it behind', async () => {
  const timers = fakeTimers();
  let release = null; let closed = false;
  const link = createLiveLink({ timers, connect: () => new Promise((r) => { release = () => r({ onClosed() {}, async close() { closed = true; } }); }) });
  link.start();
  await link.stop();
  release(); await settle();
  assert.equal(closed, true);
  assert.equal(link.state(), 'stopped');
});

test('the artist is put back after no signal, and left alone after a plain no', () => {
  assert.equal(rejoinVerdict(0), 'again');
  assert.equal(rejoinVerdict(503), 'again');
  assert.equal(rejoinVerdict(429), 'again');
  assert.equal(rejoinVerdict(408), 'again');
  assert.equal(rejoinVerdict(403), 'stop');
  assert.equal(rejoinVerdict(409), 'stop');
  assert.equal(rejoinVerdict(404), 'stop');
});

test('the artist stays in the show through a renewed sign-in and a lost connection', () => {
  const src = read('native/src/ownCamera.js');
  // The effect that starts and stops the camera must not depend on the token itself.
  const deps = src.match(/\}, \[enabled, showId, ([^\]]+)\]\); \/\/ eslint-disable-line/);
  assert.ok(deps, 'the start effect is where it was');
  assert.doesNotMatch(deps[1], /accessToken/);
  assert.match(deps[1], /signedIn/);
  assert.match(src, /state === 'disconnected' && session\.current === cam\) rejoin\(\)/);
  assert.match(src, /reconnectDelayMs/);
});

test('both players, and the console, are wired to the room', () => {
  assert.match(read('lib/player/PlayerSource.js'), /kind === 'loudentify-live'[\s\S]*createLiveRoomSource/);
  assert.match(read('native/src/player/PlayerSource.js'), /kind === 'loudentify-live'\) return <LiveRoomSource/);
  const web = read('lib/player/liveRoom.js');
  assert.match(web, /createLiveLink/);
  assert.match(web, /keepsItself: true/);
  assert.match(read('components/viewer/PlayerFrame.jsx'), /if \(src\.keepsItself\) return;/);
  const phone = read('native/src/player/LiveRoom.js');
  // What is taken from a room is decided in one place for both players.
  assert.match(read('lib/player/feedSession.js'), /autoSubscribe: false/);
  assert.match(phone, /createFeedSession\(/);
  assert.match(phone, /createLiveLink/);
  assert.match(phone, /AppState\.addEventListener/);
  // The tick tells the room which camera is on air.
  assert.match(read('app/api/artist/shows/[id]/tick/route.js'), /pushRoomState\(show\.room_name/);
  // The phone now tells the server who is watching, as the website always has.
  assert.match(read('native/app/show/[id].js'), /useViewMeter\(/);
  assert.match(read('native/src/viewMeter.js'), /\/api\/viewer\/metering/);
});

// The show itself, with YouTube off: it goes live, stays healthy and
// ends without a single call to YouTube, and is still recorded.
function memoryStore({ youtube }) {
  const shows = new Map(); const broadcasts = []; const keys = new Map(); const audits = []; const youtubeCalls = [];
  const t = Date.parse('2026-12-01T20:00:00Z');
  const api = new MockYouTubeApi();
  return {
    shows, audits, youtubeCalls, broadcasts,
    now: () => t,
    youtubeOn: () => youtube,
    async loadShow(id) { return shows.get(id) || null; },
    async updateShow(id, patch) { shows.set(id, { ...shows.get(id), ...patch }); },
    async listBroadcasts(showId) { youtubeCalls.push('listBroadcasts'); return broadcasts.filter((b) => b.show_id === showId).map((b) => ({ ...b })); },
    async insertBroadcast(row) { youtubeCalls.push('insertBroadcast'); const r = { id: `b${broadcasts.length + 1}`, attempts: 0, delivery_state: 'idle', ...row }; broadcasts.push(r); return { ...r }; },
    async updateBroadcast(id, patch) { Object.assign(broadcasts.find((x) => x.id === id), patch); },
    async apiFor() { youtubeCalls.push('apiFor'); return { api, provider: 'mock' }; },
    async storeStreamKey(id, key, url) { keys.set(id, { key_enc: key, ingest_url: url }); },
    async readStreamKey(id) { youtubeCalls.push('readStreamKey'); return keys.get(id) || null; },
    async rotateStreamKey(id) { keys.delete(id); return 1; },
    async audit(e) { audits.push(e); return { id: audits.length }; },
  };
}

test('with YouTube off a show goes live, is delivering, and is still recorded, and YouTube is never called', async () => {
  const store = memoryStore({ youtube: false });
  store.shows.set('s1', { id: 's1', title: 'Solo', artist_id: 'A', performance_mode: 'solo', room_name: 'room-s1', delivery: 'loudentify-live', delivery_state: 'idle' });
  const egress = new FakeEgress({ rootDir: fs.mkdtempSync(path.join(os.tmpdir(), 'egress-')), now: store.now });

  const r = await goLive(store, egress, { showId: 's1' });
  assert.equal(r.ok, true);
  assert.equal(r.targets, 0);
  assert.equal(r.recording, true, 'the recording does not depend on YouTube');
  assert.equal(store.shows.get('s1').state, 'live');
  assert.equal(store.shows.get('s1').delivery_state, 'ok', 'no YouTube target is not a failure when viewers watch the room');

  const tick = await deliveryTick(store, egress, { showId: 's1' });
  assert.equal(tick.state, 'ok');
  assert.deepEqual(store.youtubeCalls, [], 'nothing in the YouTube path ran');

  // A show left reading "failed" by an earlier build is put right by the next tick.
  store.shows.set('s1', { ...store.shows.get('s1'), delivery_state: 'failed' });
  await deliveryTick(store, egress, { showId: 's1' });
  assert.equal(store.shows.get('s1').delivery_state, 'ok');
});

test('with YouTube on, nothing about the old path has changed', async () => {
  const store = memoryStore({ youtube: true });
  store.shows.set('s2', { id: 's2', title: 'Solo', slated_at: '2026-12-01T21:00:00Z', artist_id: 'A', performance_mode: 'solo', room_name: 'room-s2', delivery: 'youtube', delivery_state: 'idle' });
  const egress = new FakeEgress({ rootDir: fs.mkdtempSync(path.join(os.tmpdir(), 'egress-')), now: store.now });
  const r = await goLive(store, egress, { showId: 's2' });
  assert.equal(r.targets, 1, 'a broadcast was made and the show is sent to it');
  assert.ok(store.youtubeCalls.includes('insertBroadcast'));
  assert.equal(store.broadcasts[0].state, 'live');
  assert.equal(store.shows.get('s2').delivery_state, 'ok');
  const tick = await deliveryTick(store, egress, { showId: 's2' });
  assert.equal(tick.state, 'ok');
});

test('a solo show is one picture; Versus is two, in the compositor\'s own shapes', () => {
  const a = { identity: 'contestant-a-1' }; const aClose = { identity: 'camfeed-a-close-2' }; const b = { identity: 'contestant-b-3' };
  assert.deepEqual(stageFor({ cameras: [] }), []);
  const solo = stageFor({ cameras: [a, aClose], mode: 'solo', cut: 'close' });
  assert.equal(solo.length, 1);
  assert.equal(solo[0].camera, aClose);
  assert.deepEqual(solo[0].rect, { x: 0, y: 0, w: 1, h: 1 });

  const talk = stageFor({ cameras: [a, aClose, b], mode: 'versus', view: 'conversation', cut: 'close' });
  assert.deepEqual(talk.map((l) => [l.slot, l.role]), [['a', 'half'], ['b', 'half']]);
  assert.equal(talk[0].camera, aClose, 'the cut is the first artist\'s choice');
  assert.equal(talk[1].camera, b);
  assert.ok(Math.abs(talk[0].rect.h + talk[1].rect.h - 1) < 0.001);

  const bOn = stageFor({ cameras: [a, b], mode: 'versus', view: 'b_performing' });
  assert.deepEqual(bOn.map((l) => [l.slot, l.role]), [['b', 'full'], ['a', 'corner']]);
  assert.ok(bOn[1].rect.x > 0.5 && bOn[1].rect.y > 0.5 && bOn[1].rect.x + bOn[1].rect.w <= 1 && bOn[1].rect.y + bOn[1].rect.h <= 1, 'the corner is lower right and inside the picture');

  // One artist's camera is gone: the other fills the screen.
  const alone = stageFor({ cameras: [b], mode: 'versus', view: 'conversation' });
  assert.deepEqual(alone.map((l) => [l.slot, l.role]), [['b', 'full']]);
  // Nobody is recognisable but somebody is sending: still a picture.
  assert.equal(stageFor({ cameras: [{ identity: 'someone' }], mode: 'versus' }).length, 1);
});

test('every route that hands a viewer a show hands it the same delivery', () => {
  for (const p of ['app/api/viewer/feed/route.js', 'app/api/viewer/search/route.js', 'app/api/viewer/live/route.js', 'lib/site/publicShows.js']) {
    assert.match(read(p), /forViewer\(/, `${p} shapes its shows through forViewer`);
  }
  assert.match(read('lib/showPayload.js'), /const show = forViewer\(row\);/);
});

test('a viewer\'s phone is set up for listening to music, not for a call, and put back afterwards', () => {
  const phone = read('native/src/player/LiveRoom.js');
  assert.match(phone, /configureAudio\?\.\(\{ android: \{ audioTypeOptions: AndroidAudioTypePresets\.media \} \}\)/);
  // Set before joining: the preset only applies to a room joined after it.
  assert.match(phone, /beforeJoin: soundForWatching/);
  const session = read('lib/player/feedSession.js');
  const open = session.slice(session.indexOf('async open() {'));
  assert.ok(open.indexOf('await beforeJoin()') > 0 && open.indexOf('await beforeJoin()') < open.indexOf('await join('), 'sound is set up before the room is joined');
  assert.match(phone, /soundPutBack\(\);/);
  assert.match(phone, /AndroidAudioTypePresets\.communication/);
});

test('the website does not trust a flag about sound: it tries, looks, and offers one touch', () => {
  const web = read('lib/player/liveRoom.js');
  assert.match(web, /if \(el\.paused\) ok = false;/, 'an element the browser paused is not counted as playing');
  assert.match(web, /el\.muted = true; el\.play\?\.\(\)\.catch/, 'refused sound leaves the show running silently');
  assert.match(web, /firstTouch = \(\) => \{ wantSound\(\); \};/, 'and any touch turns it on');
  assert.match(web, /unmute\(\) \{ soundOn = true; wantSound\(\); \}/);
});

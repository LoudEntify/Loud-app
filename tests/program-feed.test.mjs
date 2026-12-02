// Korey, 2 Dec, 15:00, on the build that sent every camera to every
// viewer so a cut could be instant: "No that should not be the case. The
// viewer should only receive the final product, not all 3 cameras at
// once. Viewer is viewing final product, so cuts should happen elsewhere
// while viewer receives final product."
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PROGRAM_PREFIX, isProgramIdentity, programIdentityFor, audienceRoomOf, feedModeFor, feedPlan, cleanViewerName, recheckDelayMs, PROGRAM_WAIT_MS, PROGRAM_GONE_MS, PROGRAM_RETRY_MS,
} from '../lib/player/feedRules.js';
import { createFeedSession, LET_GO_AFTER_MS } from '../lib/player/feedSession.js';
import { isPerformerIdentity, viewerIdentity } from '../lib/player/liveRoomRules.js';
import { programNote } from '../lib/program.js';
import { goLive, endShow, keepProgramFeed, deliveryTick } from '../lib/pipeline/lifecycle.js';
import { LiveKitEgress } from '../lib/pipeline/livekitEgress.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

// ── the rules ─────────────────────────────────────────────────
test('the final product has a room of its own and a name nobody else can have', () => {
  assert.equal(audienceRoomOf('show-abc'), 'show-abc-audience');
  assert.equal(audienceRoomOf(''), '');
  assert.equal(programIdentityFor('show-abc'), `${PROGRAM_PREFIX}show-abc`);
  assert.equal(isProgramIdentity(programIdentityFor('show-abc')), true);
  for (const other of ['contestant-a-1', 'camfeed-a-side-9', 'viewer-x-1', 'controller-a-2', null, undefined, 7]) assert.equal(isProgramIdentity(other), false);
});

test('a viewer is sent to the final product only when it is really there', () => {
  assert.equal(feedModeFor([{ identity: 'viewer-a-1' }, { identity: 'program-show-abc' }]), 'program');
  assert.equal(feedModeFor([{ identity: 'viewer-a-1' }]), 'direct', 'other viewers waiting in the room are not the show');
  assert.equal(feedModeFor([]), 'direct');
  assert.equal(feedModeFor(null), 'direct');
});

test('watching the final product, a viewer asks for that one stream and nothing else', () => {
  const plan = feedPlan({ mode: 'program', available: [{ identity: 'program-r' }, { identity: 'viewer-b-2' }, { identity: 'contestant-a-1' }] });
  assert.deepEqual(plan, { video: ['program-r'], audio: ['program-r'] });
});

test('without it, a viewer asks for the camera on air and the artist\'s sound: never every camera', () => {
  const available = [{ identity: 'contestant-a-1' }, { identity: 'camfeed-a-side-2' }, { identity: 'camfeed-a-close-3' }];
  const settled = feedPlan({ mode: 'direct', available, asked: ['camfeed-a-close-3'], shown: ['camfeed-a-close-3'], isPerformer: isPerformerIdentity });
  assert.deepEqual(settled.video, ['camfeed-a-close-3']);
  assert.deepEqual(settled.audio, ['contestant-a-1'], 'the sound is the artist\'s device whichever camera is on air');
  // In the middle of a cut: the one asked for and the one still on screen.
  const cutting = feedPlan({ mode: 'direct', available, asked: ['camfeed-a-side-2'], shown: ['camfeed-a-close-3'], isPerformer: isPerformerIdentity });
  assert.deepEqual(cutting.video, ['camfeed-a-side-2', 'camfeed-a-close-3']);
  assert.ok(cutting.video.length < available.length);
  // A camera that has gone is not asked for.
  assert.deepEqual(feedPlan({ mode: 'direct', available, asked: ['camfeed-a-wide-9'], shown: [] }).video, []);
});

test('a viewer cannot name itself as a camera, a controller or the programme', () => {
  const mine = viewerIdentity('8f2c');
  assert.equal(cleanViewerName(mine), mine);
  for (const bad of ['program-show-abc', 'contestant-a-1', 'camfeed-a-side-1', 'controller-a-1', '', null, 'viewer-', 'viewer-a b']) {
    const got = cleanViewerName(bad);
    assert.match(got, /^viewer-[A-Za-z0-9_-]+$/);
    assert.equal(isProgramIdentity(got), false);
  }
  assert.equal(cleanViewerName('viewer-a b'), 'viewer-ab');
});

test('the final product is asked after often while a show is starting, then every half minute', () => {
  assert.equal(recheckDelayMs(0), 5000);
  assert.equal(recheckDelayMs(59000), 5000);
  assert.equal(recheckDelayMs(60000), 30000);
});

// ── a stand-in for LiveKit ────────────────────────────────────
const RoomEvent = Object.fromEntries(['TrackSubscribed', 'TrackUnsubscribed', 'TrackPublished', 'TrackUnpublished', 'TrackMuted', 'TrackUnmuted', 'ParticipantConnected', 'ParticipantDisconnected', 'RoomMetadataChanged', 'Reconnecting', 'Reconnected', 'Disconnected'].map((k) => [k, k]));

function makeWorld() {
  const world = { rooms: new Map(), joined: [], timers: [], clock: 1_800_000_000_000, asks: [] };
  const roomOf = (name) => { if (!world.rooms.has(name)) world.rooms.set(name, { name, metadata: '', people: new Map(), watchers: new Set() }); return world.rooms.get(name); };
  world.roomOf = roomOf;
  /** Someone starts sending into a room. kinds: 'video' and/or 'audio'. */
  world.publish = (roomName, identity, kinds = ['video']) => {
    const r = roomOf(roomName);
    r.people.set(identity, kinds);
    for (const w of r.watchers) w._arrive(identity, kinds);
  };
  world.leave = (roomName, identity) => {
    const r = roomOf(roomName);
    r.people.delete(identity);
    for (const w of r.watchers) w._depart(identity);
  };
  world.note = (roomName, metadata) => { const r = roomOf(roomName); r.metadata = metadata; for (const w of r.watchers) { w.metadata = metadata; w._emit(RoomEvent.RoomMetadataChanged); } };

  class Room {
    constructor() { this.remoteParticipants = new Map(); this.handlers = new Map(); this.metadata = ''; this.name = null; this.setCalls = []; }
    on(e, fn) { if (!this.handlers.has(e)) this.handlers.set(e, []); this.handlers.get(e).push(fn); return this; }
    _emit(e, ...args) { for (const fn of this.handlers.get(e) || []) fn(...args); }
    async connect(url, token, opts) {
      assert.equal(opts?.autoSubscribe, false, 'nothing is taken that was not asked for');
      const r = roomOf(token);
      this.name = token; this.metadata = r.metadata; this.real = r;
      r.watchers.add(this);
      world.joined.push(token);
      for (const [identity, kinds] of r.people) this._arrive(identity, kinds, true);
    }
    _arrive(identity, kinds, quiet = false) {
      const p = { identity, trackPublications: new Map() };
      for (const kind of kinds) {
        const pub = {
          kind, source: kind === 'video' ? 'camera' : 'microphone', isMuted: false, track: null, sid: `${identity}-${kind}`,
          setSubscribed: (want) => {
            this.setCalls.push([identity, kind, want]);
            pub.track = want ? { sid: pub.sid, kind } : null;
            this._emit(want ? RoomEvent.TrackSubscribed : RoomEvent.TrackUnsubscribed, pub.track, pub, p);
          },
        };
        p.trackPublications.set(pub.sid, pub);
      }
      this.remoteParticipants.set(identity, p);
      if (!quiet) this._emit(RoomEvent.ParticipantConnected, p);
    }
    _depart(identity) {
      const p = this.remoteParticipants.get(identity);
      if (!p) return;
      this.remoteParticipants.delete(identity);
      this._emit(RoomEvent.ParticipantDisconnected, p);
    }
    /** What this viewer is being sent right now. */
    taking(kind = 'video') {
      const out = [];
      this.remoteParticipants.forEach((p) => p.trackPublications.forEach((pub) => { if (pub.kind === kind && pub.track) out.push(p.identity); }));
      return out;
    }
    async disconnect() { if (this.gone) return; this.gone = true; this.real?.watchers.delete(this); this._emit(RoomEvent.Disconnected, 'left'); }
    /** LiveKit gives up on the connection. */
    _fail() { this.gone = true; this.real?.watchers.delete(this); this._emit(RoomEvent.Disconnected, 'failed'); }
  }
  world.Room = Room;
  world.timersApi = {
    set: (fn, ms) => { const t = { fn, at: world.clock + ms, id: Symbol('t') }; world.timers.push(t); return t.id; },
    clear: (id) => { world.timers = world.timers.filter((t) => t.id !== id); },
  };
  /** Let time pass, running whatever falls due, in order. */
  world.pass = async (ms) => {
    const until = world.clock + ms;
    for (;;) {
      const next = world.timers.filter((t) => t.at <= until).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      world.timers = world.timers.filter((t) => t !== next);
      world.clock = next.at;
      next.fn();
      for (let i = 0; i < 20; i += 1) await Promise.resolve();
    }
    world.clock = until;
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
  };
  return world;
}

const SHOW = { id: 's1', room_name: 'show-1', performance_mode: 'solo', orientation: 'portrait' };
const AUD = audienceRoomOf(SHOW.room_name);
const PROG = programIdentityFor(SHOW.room_name);

/** A viewer, with a stage that goes to whatever is asked for as soon as it has arrived (as the real one does once a frame is in). */
function viewer(world, { stageFollows = true } = {}) {
  const screen = { onAir: [], changes: 0, moves: [] };
  let session = null;
  const settle = () => {
    if (!stageFollows || !session) return;
    for (let i = 0; i < 6; i += 1) {
      const v = session.view();
      const have = new Set(v.feeds.map((f) => f.identity));
      const next = v.layers.every((L) => have.has(L.identity)) && v.layers.length ? v.layers.map((L) => L.identity) : screen.onAir;
      if (next.join() === screen.onAir.join()) return;
      screen.onAir = next;
      session.stageChanged();
    }
  };
  session = createFeedSession({
    show: () => SHOW,
    ask: async ({ want = null, check = false } = {}) => {
      world.asks.push({ want, check });
      const mode = want === 'direct' ? 'direct' : feedModeFor([...world.roomOf(AUD).people.keys()].map((identity) => ({ identity })));
      if (check) return { mode };
      const room = mode === 'program' ? AUD : SHOW.room_name;
      return { mode, room, url: 'wss://lk.example', token: room };
    },
    livekit: { Room: world.Room, RoomEvent },
    held: () => screen.onAir,
    onChange: () => { screen.changes += 1; settle(); },
    onMove: (what) => screen.moves.push(what),
    timers: world.timersApi,
    now: () => world.clock,
  });
  return { session, screen, settle, roomNamed: (name) => [...world.roomOf(name).watchers][0] || null };
}

function stageOfThree(world) {
  world.publish(SHOW.room_name, 'contestant-a-1', ['video', 'audio']);
  world.publish(SHOW.room_name, 'camfeed-a-side-2', ['video']);
  world.publish(SHOW.room_name, 'camfeed-a-close-3', ['video']);
  world.note(SHOW.room_name, programNote({ cut: 'main' }));
}

test('with the final product there, a viewer is in the audience room, receives one stream, and never enters the room the cameras are in', async () => {
  const world = makeWorld();
  stageOfThree(world);
  world.publish(AUD, PROG, ['video', 'audio']);
  const v = viewer(world);
  await v.session.open();
  await world.pass(0);

  assert.deepEqual(world.joined, [AUD], 'one room joined, and it is not the one with the cameras');
  const room = v.roomNamed(AUD);
  assert.deepEqual(room.taking('video'), [PROG]);
  assert.deepEqual(room.taking('audio'), [PROG]);
  const view = v.session.view();
  assert.equal(view.mode, 'program');
  assert.deepEqual(view.layers.map((L) => [L.identity, L.role, L.look.lut]), [[PROG, 'full', 'none']], 'one full picture, with no look put on it here: the looks are already in it');
  assert.deepEqual(view.transition, { type: 'cut', durationMs: 0 });
  assert.deepEqual(view.audio.map((a) => a.identity), [PROG]);
  assert.equal(view.picture, true);

  // The artist cuts, three times. The viewer's player does nothing at
  // all: the cut is in the stream.
  const before = room.setCalls.length;
  for (const cut of ['close', 'side', 'main']) world.note(SHOW.room_name, programNote({ cut }));
  await world.pass(0);
  assert.equal(room.setCalls.length, before);
  assert.deepEqual(world.joined, [AUD]);
  await v.session.close();
});

test('without the final product a viewer is sent one camera, and on a cut two for a moment, never all three', async () => {
  const world = makeWorld();
  stageOfThree(world);
  const v = viewer(world, { stageFollows: false });
  await v.session.open();
  const room = v.roomNamed(SHOW.room_name);
  assert.deepEqual(world.joined, [SHOW.room_name]);
  assert.deepEqual(room.taking('video'), ['contestant-a-1']);
  assert.deepEqual(room.taking('audio'), ['contestant-a-1']);
  // The stage draws it.
  v.screen.onAir = ['contestant-a-1']; v.session.stageChanged();

  let most = room.taking('video').length;
  const seen = () => { most = Math.max(most, room.taking('video').length); };

  // Cut to the close camera. It is asked for, and the main camera is
  // kept until the stage has gone to the close one.
  world.note(SHOW.room_name, programNote({ cut: 'close' }));
  seen();
  assert.deepEqual(room.taking('video').sort(), ['camfeed-a-close-3', 'contestant-a-1']);
  assert.equal(v.session.view().layers[0].identity, 'camfeed-a-close-3');
  // The stage has its first frame and cuts.
  v.screen.onAir = ['camfeed-a-close-3']; v.session.stageChanged();
  seen();
  assert.deepEqual(room.taking('video'), ['camfeed-a-close-3'], 'the camera cut away from is let go');
  assert.deepEqual(room.taking('audio'), ['contestant-a-1'], 'and the sound never moved');

  // And to the side camera.
  world.note(SHOW.room_name, programNote({ cut: 'side' }));
  seen();
  v.screen.onAir = ['camfeed-a-side-2']; v.session.stageChanged();
  seen();
  assert.deepEqual(room.taking('video'), ['camfeed-a-side-2']);
  assert.ok(most <= 2, `at most two pictures at once, saw ${most}`);

  // Each track was asked for or let go once per change, not on every event.
  const calls = room.setCalls.filter(([id, kind]) => id === 'contestant-a-1' && kind === 'video');
  assert.deepEqual(calls.map((c) => c[2]), [true, false]);
  await v.session.close();
});

test('a show starting: the viewer who was early is moved to the final product when it arrives, with the camera kept until it is on screen', async () => {
  const world = makeWorld();
  stageOfThree(world);
  const v = viewer(world, { stageFollows: false });
  await v.session.open();
  v.screen.onAir = ['contestant-a-1']; v.session.stageChanged();
  assert.equal(v.session.view().mode, 'direct');

  // Five seconds on the recorder is not up yet: asked, and nothing changes.
  await world.pass(5000);
  assert.deepEqual(world.joined, [SHOW.room_name]);
  // Then it is.
  world.publish(AUD, PROG, ['video', 'audio']);
  await world.pass(5000);
  assert.deepEqual(world.joined, [SHOW.room_name, AUD]);
  const view = v.session.view();
  assert.equal(view.mode, 'program');
  assert.deepEqual(view.layers.map((L) => L.identity), [PROG]);
  // Both pictures are here for the moment of the change: the camera
  // still on screen, and the final product about to be.
  assert.deepEqual(view.feeds.map((f) => f.identity).sort(), ['contestant-a-1', PROG].sort());
  assert.deepEqual(view.audio.map((a) => a.identity), [PROG], 'one sound at a time: the feed being watched');
  assert.deepEqual(v.roomNamed(SHOW.room_name).taking('audio'), [], 'the artist\'s direct sound is let go, or a phone would play both');

  // The stage draws the final product: the cameras' room is left.
  v.screen.onAir = [PROG]; v.session.stageChanged();
  assert.equal(v.roomNamed(SHOW.room_name), null);
  assert.deepEqual(v.session.view().feeds.map((f) => f.identity), [PROG]);
  assert.deepEqual(v.screen.moves, ['program']);
  assert.equal(v.session.debug().rechecking, false, 'and it stops asking');
  await v.session.close();
});

test('a stage that never reports back does not keep the cameras\' room open', async () => {
  const world = makeWorld();
  stageOfThree(world);
  const v = viewer(world, { stageFollows: false });
  await v.session.open();
  v.screen.onAir = ['contestant-a-1']; v.session.stageChanged();
  world.publish(AUD, PROG, ['video', 'audio']);
  await world.pass(5000);
  assert.equal(v.session.view().mode, 'program');
  assert.ok(v.roomNamed(SHOW.room_name));
  await world.pass(LET_GO_AFTER_MS);
  assert.equal(v.roomNamed(SHOW.room_name), null);
  await v.session.close();
});

test('the final product stops mid-show: the viewer is sent the camera on air, and the show goes on', async () => {
  const world = makeWorld();
  stageOfThree(world);
  world.note(SHOW.room_name, programNote({ cut: 'close' }));
  world.publish(AUD, PROG, ['video', 'audio']);
  const v = viewer(world);
  await v.session.open();
  await world.pass(0);
  assert.equal(v.session.view().mode, 'program');

  world.leave(AUD, PROG);
  await world.pass(0);
  // Its place on screen is kept while it is waited for (the stage holds the last frame).
  assert.deepEqual(v.session.view().layers.map((L) => L.identity), [PROG]);
  assert.equal(v.session.view().picture, false);
  assert.deepEqual(world.joined, [AUD], 'not at once: a stream can stumble');
  assert.ok(PROGRAM_GONE_MS < PROGRAM_WAIT_MS, 'gone from the room is given up on sooner than there with no picture');

  await world.pass(PROGRAM_GONE_MS);
  assert.deepEqual(world.joined, [AUD, SHOW.room_name]);
  assert.deepEqual(world.asks.at(-1), { want: 'direct', check: false });
  const view = v.session.view();
  assert.equal(view.mode, 'direct');
  assert.deepEqual(view.layers.map((L) => L.identity), ['camfeed-a-close-3'], 'the camera that is on air, not the first one found');
  assert.deepEqual(v.roomNamed(SHOW.room_name).taking('video'), ['camfeed-a-close-3']);
  assert.deepEqual(v.roomNamed(SHOW.room_name).taking('audio'), ['contestant-a-1']);
  assert.equal(v.roomNamed(AUD), null);
  assert.deepEqual(v.screen.moves, ['direct']);

  // It is not tried again straight away, even if the server says it is back…
  world.publish(AUD, PROG, ['video', 'audio']);
  await world.pass(60000);
  assert.equal(v.session.view().mode, 'direct');
  // …but it is, later.
  await world.pass(PROGRAM_RETRY_MS);
  assert.equal(v.session.view().mode, 'program');
  await v.session.close();
});

test('told the final product is there, and it has no picture: the viewer is not left looking at nothing', async () => {
  const world = makeWorld();
  stageOfThree(world);
  world.publish(AUD, PROG, []);            // in the room, sending nothing
  const v = viewer(world);
  await v.session.open();
  assert.equal(v.session.view().mode, 'program');
  assert.equal(v.session.view().picture, false);
  await world.pass(PROGRAM_GONE_MS);
  assert.equal(v.session.view().mode, 'program', 'it is in the room: it is given the longer wait');
  await world.pass(PROGRAM_WAIT_MS - PROGRAM_GONE_MS);
  assert.equal(v.session.view().mode, 'direct');
  assert.equal(v.session.view().picture, true);
  await v.session.close();
});

test('the room being watched is lost for good: the player is told, so it can start again', async () => {
  const world = makeWorld();
  stageOfThree(world);
  world.publish(AUD, PROG, ['video', 'audio']);
  const v = viewer(world);
  await v.session.open();
  let closed = null;
  v.session.onClosed((why) => { closed = why; });
  v.roomNamed(AUD)._fail();
  assert.equal(closed, 'failed');
  // And nothing is left running.
  assert.equal(world.timers.length, 0);
  assert.deepEqual(v.session.debug().rooms, { program: false, direct: false });
});

test('leaving closes every room and stops every timer', async () => {
  const world = makeWorld();
  stageOfThree(world);
  const v = viewer(world);
  await v.session.open();
  assert.ok(world.timers.length > 0, 'it was going to ask after the final product');
  await v.session.close();
  assert.equal(world.timers.length, 0);
  assert.equal(world.roomOf(SHOW.room_name).watchers.size, 0);
});

// ── the server side ───────────────────────────────────────────
function memoryStore(show, extra = {}) {
  const shows = new Map([[show.id, show]]);
  const audits = [];
  return {
    shows, audits,
    now: () => Date.parse('2026-12-02T16:00:00Z'),
    youtubeOn: () => false,
    async loadShow(id) { return shows.get(id) || null; },
    async updateShow(id, patch) { shows.set(id, { ...shows.get(id), ...patch }); },
    async listBroadcasts() { return []; },
    async audit(e) { audits.push(e); },
    ...extra,
  };
}
const fakeEgress = (over = {}) => {
  const seen = [];
  return { seen, state: 'idle', async start(args) { seen.push(args); return { ok: true, egressId: 'EG_1', recordingPath: null }; }, pushFrame() {}, health: () => ({}), async stop() { return {}; }, ...over };
};

test('going live sends the composed picture to the audience room\'s address, drawn by the programme page, in the show\'s shape', async () => {
  const store = memoryStore({ id: 's1', artist_id: 'A', room_name: 'show-1', performance_mode: 'solo', orientation: 'landscape' }, {
    async programTarget(show) { return { ingestUrl: 'rtmps://in.example/x', streamKey: `key-${show.room_name}`, templateBase: 'https://staging.example' }; },
  });
  const egress = fakeEgress();
  const r = await goLive(store, egress, { showId: 's1' });
  assert.equal(r.ok, true);
  assert.equal(r.programFeed, true);
  assert.equal(egress.seen[0].templateBase, 'https://staging.example', 'the recorder is told where the page was found');
  assert.deepEqual(egress.seen[0].targets, [{ broadcastId: 'program', ingestUrl: 'rtmps://in.example/x', streamKey: 'key-show-1' }]);
  assert.equal(egress.seen[0].template, 'program');
  assert.deepEqual([egress.seen[0].frame.w, egress.seen[0].frame.h], [1920, 1080]);
  assert.equal(store.shows.get('s1').state, 'live');
  // The key is a secret: it is in no audit entry and not in what the console is told.
  assert.doesNotMatch(JSON.stringify(store.audits), /key-show-1/);
  assert.doesNotMatch(JSON.stringify(r), /key-show-1/);
});

test('no address for the final product does not stop a show starting', async () => {
  for (const programTarget of [async () => null, async () => { throw new Error('ingress is not enabled'); }]) {
    const store = memoryStore({ id: 's1', artist_id: 'A', room_name: 'show-1' }, { programTarget });
    const egress = fakeEgress();
    const r = await goLive(store, egress, { showId: 's1' });
    assert.equal(r.ok, true);
    assert.equal(r.programFeed, false);
    assert.ok(r.programError);
    assert.equal(egress.seen[0].template, null, 'and the recording is made as it was before');
    assert.equal(store.shows.get('s1').state, 'live');
    assert.ok(store.audits.some((a) => a.action === 'show.program_feed_failed'));
  }
});

test('a store that cannot make an address (the tests, a laptop) is as it always was', async () => {
  const store = memoryStore({ id: 's1', artist_id: 'A', room_name: 'show-1' });
  const egress = fakeEgress();
  const r = await goLive(store, egress, { showId: 's1' });
  assert.equal(r.ok, true); assert.equal(r.programFeed, false); assert.equal(r.programError, null);
  assert.deepEqual(egress.seen[0].targets, []);
  assert.ok(!store.audits.some((a) => a.action === 'show.program_feed_failed'));
});

test('a composite that did not start at Go live is started by the heartbeat, once, and not asked after more than it should be', async () => {
  let running = false;
  let due = true;
  const store = memoryStore({ id: 's1', artist_id: 'A', room_name: 'show-1', actual_started_at: '2026-12-02T15:59:00Z', delivery_state: 'ok' }, {
    async programTarget() { return { ingestUrl: 'rtmps://in.example/x', streamKey: 'k' }; },
    dueForProgramCheck: () => due,
  });
  const egress = fakeEgress({ async running() { return running; } });
  const first = await deliveryTick(store, egress, { showId: 's1' });
  assert.equal(first.state, 'ok');
  assert.equal(first.programFeed, 'on');
  assert.equal(egress.seen.length, 1);
  assert.equal(egress.seen[0].template, 'program');
  assert.ok(store.audits.some((a) => a.action === 'show.program_feed_started'));
  // It is running now: asked, and left alone.
  running = true;
  await deliveryTick(store, egress, { showId: 's1' });
  assert.equal(egress.seen.length, 1);
  // Asked lately: LiveKit is not asked at all.
  running = false; due = false;
  const quiet = await keepProgramFeed(store, egress, { show: store.shows.get('s1') });
  assert.equal(quiet.reason, 'asked_lately');
  assert.equal(egress.seen.length, 1);
});

test('a composite that will not start does not fail the heartbeat, and is not written to the audit log every minute', async () => {
  const store = memoryStore({ id: 's1', artist_id: 'A', room_name: 'show-1', actual_started_at: '2026-12-02T15:59:00Z', delivery_state: 'ok' }, {
    async programTarget() { return { ingestUrl: 'rtmps://in.example/x', streamKey: 'k' }; },
  });
  const egress = fakeEgress({ async running() { return false; }, async start() { throw new Error('egress minutes exceeded'); } });
  for (let i = 0; i < 3; i += 1) {
    const t = await deliveryTick(store, egress, { showId: 's1' });
    assert.equal(t.state, 'ok');
    assert.equal(t.programFeed, 'egress minutes exceeded');
  }
  assert.equal(store.audits.length, 0);
});

test('a show that has not started, has ended, or goes out on YouTube is never given a composite by the heartbeat', async () => {
  const egress = fakeEgress({ async running() { return false; } });
  const target = { async programTarget() { return { ingestUrl: 'rtmps://in.example/x', streamKey: 'k' }; } };
  const notStarted = memoryStore({ id: 's1', room_name: 'r' }, target);
  assert.equal((await keepProgramFeed(notStarted, egress, { show: notStarted.shows.get('s1') })).reason, 'not_live');
  const ended = memoryStore({ id: 's1', room_name: 'r', actual_started_at: 'x', actual_ended_at: 'y' }, target);
  assert.equal((await keepProgramFeed(ended, egress, { show: ended.shows.get('s1') })).reason, 'not_live');
  const yt = memoryStore({ id: 's1', room_name: 'r', actual_started_at: 'x' }, { ...target, youtubeOn: () => true });
  assert.equal((await keepProgramFeed(yt, egress, { show: yt.shows.get('s1') })).reason, 'not_applicable');
  assert.equal(egress.seen.length, 0);
});

test('ending a show stops whatever is composing its room, and takes the address away', async () => {
  const dropped = [];
  const stoppedRooms = [];
  const store = memoryStore({ id: 's1', artist_id: 'A', room_name: 'show-1', actual_started_at: '2026-12-02T15:00:00Z' }, { async dropProgramTarget(show) { dropped.push(show.room_name); } });
  // A process that did not start the composite: its handle says idle.
  const egress = fakeEgress({ state: 'idle', async stopRoom(room) { stoppedRooms.push(room); return { stopped: 1 }; } });
  const r = await endShow(store, egress, { showId: 's1' });
  assert.equal(r.ok, true);
  assert.deepEqual(stoppedRooms, ['show-1']);
  assert.deepEqual(dropped, ['show-1']);
  assert.equal(store.shows.get('s1').state, 'ended');
});

const ENV = { LIVEKIT_API_KEY: 'k', LIVEKIT_API_SECRET: 's', LIVEKIT_URL: 'wss://lk.example', EGRESS_TEMPLATE_BASE_URL: 'https://loudentify.app/' };
function egressClient(calls, active = []) {
  return {
    async listEgress(q) { calls.push(['list', q]); return active; },
    async startRoomCompositeEgress(room, outputs, opts) { calls.push(['start', room, outputs, opts]); return { egressId: 'EG_9' }; },
    async stopEgress(id) { calls.push(['stop', id]); return {}; },
  };
}

test('the real compositor loads the programme page, at the size of the show, and sends it to the address given', async () => {
  const calls = [];
  const e = new LiveKitEgress({ env: ENV, clientFactory: () => egressClient(calls) });
  const r = await e.start({ room: 'show-1', targets: [{ broadcastId: 'program', ingestUrl: 'rtmps://in.example/x/', streamKey: 'abc' }], recordOnly: true, template: 'program', frame: { w: 1920, h: 1080 } });
  assert.equal(r.ok, true);
  const [, room, outputs, opts] = calls.find((c) => c[0] === 'start');
  assert.equal(room, 'show-1');
  assert.deepEqual(outputs.stream.urls, ['rtmps://in.example/x/abc']);
  assert.equal(opts.customBaseUrl, 'https://loudentify.app/egress/program');
  assert.deepEqual([opts.encodingOptions.width, opts.encodingOptions.height], [1920, 1080]);
  // Without a shape it is portrait, as every show was.
  const calls2 = [];
  await new LiveKitEgress({ env: ENV, clientFactory: () => egressClient(calls2) }).start({ room: 'r', targets: [{ ingestUrl: 'rtmps://a', streamKey: 'k' }], template: 'program' });
  const o2 = calls2.find((c) => c[0] === 'start')[3];
  assert.deepEqual([o2.encodingOptions.width, o2.encodingOptions.height], [1080, 1920]);
  // And the pilot's page is untouched.
  const calls3 = [];
  await new LiveKitEgress({ env: ENV, clientFactory: () => egressClient(calls3) }).start({ room: 'r', targets: [{ ingestUrl: 'rtmp://a', streamKey: 'k' }], frame: { w: 1920, h: 1080 } });
  const o3 = calls3.find((c) => c[0] === 'start')[3];
  assert.equal(o3.customBaseUrl, 'https://loudentify.app/egress');
  assert.deepEqual([o3.encodingOptions.width, o3.encodingOptions.height], [1080, 1920]);
});

test('a process that never started the composite can still find it and stop it', async () => {
  const calls = [];
  const e = new LiveKitEgress({ env: ENV, clientFactory: () => egressClient(calls, [{ egressId: 'EG_a' }, { egressId: 'EG_b' }]) });
  assert.equal(e.egressId, null);
  assert.equal(await e.running('show-1'), true);
  const r = await e.stopRoom('show-1');
  assert.equal(r.stopped, 2);
  assert.deepEqual(calls.filter((c) => c[0] === 'stop').map((c) => c[1]), ['EG_a', 'EG_b']);
  assert.deepEqual(calls.find((c) => c[0] === 'list')[1], { roomName: 'show-1', active: true });
  // Nothing configured: nothing asked, nothing thrown.
  const bare = new LiveKitEgress({ env: {}, clientFactory: () => { throw new Error('must not be built'); } });
  assert.equal(await bare.running('r'), false);
  assert.deepEqual(await bare.stopRoom('r'), { stopped: 0 });
});

test('the address is made once per show, found again on a second ask, and removed at the end', async () => {
  const { ensureProgramTarget, dropProgramTarget } = await import('../lib/pipeline/programFeed.js');
  const made = [];
  const client = {
    list: [],
    async listIngress(q) { made.push(['list', q.roomName]); return this.list; },
    async createIngress(type, opts) { made.push(['create', type, opts]); const info = { ingressId: 'IN_1', url: 'rtmps://in.example/x', streamKey: 'sekret', participantIdentity: opts.participantIdentity }; this.list.push(info); return info; },
    async deleteIngress(id) { made.push(['delete', id]); this.list = this.list.filter((i) => i.ingressId !== id); },
  };
  const template = async () => ({ base: 'https://staging.example', tried: [] });
  const a = await ensureProgramTarget({ room: 'show-1', client, template });
  assert.deepEqual(a, { ingestUrl: 'rtmps://in.example/x', streamKey: 'sekret', ingressId: 'IN_1', room: 'show-1-audience', templateBase: 'https://staging.example', encoding: 'set' });
  const create = made.find((m) => m[0] === 'create');
  assert.equal(create[2].roomName, 'show-1-audience', 'it publishes into the audience room, not the room the cameras are in');
  assert.equal(create[2].participantIdentity, programIdentityFor('show-1'));
  const b = await ensureProgramTarget({ room: 'show-1', client, template });
  assert.equal(b.ingressId, 'IN_1');
  assert.equal(b.encoding, 'kept');
  assert.equal(made.filter((m) => m[0] === 'create').length, 1);
  assert.deepEqual(await dropProgramTarget({ room: 'show-1', client }), { removed: 1 });
  assert.equal(client.list.length, 0);
  // No LiveKit, or no room: nothing, quietly.
  assert.equal(await ensureProgramTarget({ room: 'show-1', client: null, template }), null);
  assert.equal(await ensureProgramTarget({ room: '', client, template }), null);
  // The page that composes the show is not anywhere: no address is made, and the reason says where it was looked for.
  const before = made.filter((m) => m[0] === 'create').length;
  await assert.rejects(() => ensureProgramTarget({ room: 'show-2', client, template: async () => ({ base: null, tried: [{ base: 'https://loudentify.app', status: '404' }] }) }), /did not answer \(loudentify\.app: 404\)/);
  assert.equal(made.filter((m) => m[0] === 'create').length, before);
  assert.deepEqual(await dropProgramTarget({ room: 'show-1', client: null }), { removed: 0 });
});

test('viewers are passed the show in its own shape, with a smaller copy for a poor connection, and music-quality stereo', async () => {
  const { ensureProgramTarget, programEncoding } = await import('../lib/pipeline/programFeed.js');
  const template = async () => ({ base: 'https://staging.example', tried: [] });
  const portrait = programEncoding({ w: 1080, h: 1920 });
  const layers = portrait.video.toJson().options.layers;
  assert.deepEqual(layers.map((L) => [L.quality, L.width, L.height]), [['HIGH', 1080, 1920], ['MEDIUM', 540, 960]], 'upright, not a landscape preset');
  assert.equal(portrait.video.toJson().options.frameRate, 30);
  assert.equal(portrait.audio.toJson().preset, 'OPUS_STEREO_96KBPS');
  assert.deepEqual(programEncoding({ w: 1920, h: 1080 }).video.toJson().options.layers.map((L) => [L.width, L.height]), [[1920, 1080], [960, 540]]);
  assert.deepEqual(programEncoding(null).video.toJson().options.layers[0].height, 1920, 'no shape given is portrait, as every show was');
  for (const L of programEncoding({ w: 1082, h: 1918 }).video.toJson().options.layers.slice(1)) assert.ok(L.width % 2 === 0 && L.height % 2 === 0, 'the smaller copy has even sides');

  // The settings are sent when the address is made.
  const sent = [];
  const client = { async listIngress() { return []; }, async createIngress(type, opts) { sent.push(opts); return { ingressId: 'IN_2', url: 'rtmps://in.example/x', streamKey: 'k', participantIdentity: opts.participantIdentity }; } };
  await ensureProgramTarget({ room: 'show-9', frame: { w: 1920, h: 1080 }, client, template });
  assert.equal(sent[0].video.toJson().options.layers[0].width, 1920);
  assert.ok(sent[0].audio);
  // LiveKit refuses the settings: the address is still made, with LiveKit's own, and it says so.
  const sent2 = [];
  const fussy = { async listIngress() { return []; }, async createIngress(type, opts) { sent2.push(opts); if (opts.video) throw new Error('unsupported layers'); return { ingressId: 'IN_3', url: 'rtmps://in.example/x', streamKey: 'k', participantIdentity: opts.participantIdentity }; } };
  const r = await ensureProgramTarget({ room: 'show-8', client: fussy, template });
  assert.equal(r.encoding, 'default');
  assert.equal(sent2.length, 2);
  assert.equal(sent2[1].video, undefined);
});

test('the recorder is only ever sent to an address where the programme page really is', async () => {
  const { findProgramTemplate, programTemplateCandidates, PROGRAM_PAGE_TITLE } = await import('../lib/pipeline/programFeed.js');
  // Staging: its own address is tried before the live site the pilot's page is loaded from.
  const staging = { VERCEL_ENV: 'preview', VERCEL_BRANCH_URL: 'loud-app-git-staging.example.app', VERCEL_PROJECT_PRODUCTION_URL: 'loudentify.app', EGRESS_TEMPLATE_BASE_URL: 'https://loudentify.app/' };
  assert.deepEqual(programTemplateCandidates(staging), ['https://loud-app-git-staging.example.app', 'https://loudentify.app']);
  assert.deepEqual(programTemplateCandidates({ ...staging, SITE_URL: 'https://set-by-hand.example/' })[0], 'https://set-by-hand.example');
  assert.deepEqual(programTemplateCandidates({ VERCEL_ENV: 'production', VERCEL_BRANCH_URL: 'x.example', VERCEL_PROJECT_PRODUCTION_URL: 'loudentify.app', EGRESS_TEMPLATE_BASE_URL: 'https://loudentify.app' }), ['https://loudentify.app']);
  assert.match(read('app/egress/program/page.js'), new RegExp(`title: '${PROGRAM_PAGE_TITLE}'`), 'the page carries the title it is recognised by');

  const page = `<html><head><title>${PROGRAM_PAGE_TITLE}</title></head></html>`;
  const answers = (map) => async (url) => { const hit = map[url]; if (!hit) throw new Error('unreachable'); return { ok: hit.status === 200, status: hit.status, text: async () => hit.body || '' }; };
  // The first address has it.
  let r = await findProgramTemplate({ env: staging, now: 1, fetcher: answers({ 'https://loud-app-git-staging.example.app/egress/program': { status: 200, body: page } }) });
  assert.equal(r.base, 'https://loud-app-git-staging.example.app');
  // Behind a sign-in, and the live site has no such page yet: nowhere, and it says what each said.
  const locked = { ...staging, VERCEL_BRANCH_URL: 'locked.example.app' };
  r = await findProgramTemplate({ env: locked, now: 1, fetcher: answers({ 'https://locked.example.app/egress/program': { status: 401 }, 'https://loudentify.app/egress/program': { status: 404 } }) });
  assert.equal(r.base, null);
  assert.deepEqual(r.tried, [{ base: 'https://locked.example.app', status: '401' }, { base: 'https://loudentify.app', status: '404' }]);
  // An address that answers 200 with some other page (a holding page) is not the programme page.
  const holding = { ...staging, VERCEL_BRANCH_URL: 'holding.example.app' };
  r = await findProgramTemplate({ env: holding, now: 1, fetcher: answers({ 'https://holding.example.app/egress/program': { status: 200, body: '<title>Coming soon</title>' }, 'https://loudentify.app/egress/program': { status: 200, body: page } }) });
  assert.equal(r.base, 'https://loudentify.app');
  assert.equal(r.tried[0].status, 'another page');
  // Found once, it is not asked for again for a while; not found, it is asked again after a minute.
  let asked = 0;
  const counting = async () => { asked += 1; throw new Error('down'); };
  const flaky = { VERCEL_ENV: 'preview', VERCEL_BRANCH_URL: 'flaky.example.app' };
  await findProgramTemplate({ env: flaky, now: 1000, fetcher: counting });
  await findProgramTemplate({ env: flaky, now: 2000, fetcher: counting });
  assert.equal(asked, 1);
  await findProgramTemplate({ env: flaky, now: 70000, fetcher: counting });
  assert.equal(asked, 2);
});

test('the real compositor is sent to the address the page was found at, and the pilot\'s page stays where it was', async () => {
  const calls = [];
  await new LiveKitEgress({ env: ENV, clientFactory: () => egressClient(calls) }).start({ room: 'r', targets: [{ ingestUrl: 'rtmps://a', streamKey: 'k' }], template: 'program', templateBase: 'https://staging.example/' });
  assert.equal(calls.find((c) => c[0] === 'start')[3].customBaseUrl, 'https://staging.example/egress/program');
  const calls2 = [];
  await new LiveKitEgress({ env: ENV, clientFactory: () => egressClient(calls2) }).start({ room: 'r', targets: [{ ingestUrl: 'rtmp://a', streamKey: 'k' }], templateBase: 'https://staging.example' });
  assert.equal(calls2.find((c) => c[0] === 'start')[3].customBaseUrl, 'https://loudentify.app/egress');
});

// ── the players and the route are wired to it ─────────────────
test('both players watch through the feed session and ask the feed route, not for every camera', () => {
  for (const file of ['lib/player/liveRoom.js', 'native/src/player/LiveRoom.js']) {
    const src = read(file);
    assert.match(src, /createFeedSession\(/, `${file} uses the session`);
    assert.match(src, /\/api\/viewer\/show\/\$\{[^}]+\}\/feed/, `${file} asks where to watch`);
    assert.doesNotMatch(src, /\/api\/token/, `${file} no longer joins the cameras' room by itself`);
    assert.doesNotMatch(src, /setSubscribed/, `${file} leaves what is taken to the session`);
  }
});

test('the way in for a viewer can watch and do nothing else, under a viewer\'s name', () => {
  const src = read('app/api/viewer/show/[id]/feed/route.js');
  assert.match(src, /canPublish: false/);
  assert.match(src, /canPublishData: false/);
  assert.doesNotMatch(src, /canPublish: true/);
  assert.match(src, /cleanViewerName\(searchParams\.get\('identity'\)\)/);
  assert.match(src, /rateLimit\(/);
});

test('the programme page writes nothing on the picture and tells the recorder when it is ready and when it is over', () => {
  const src = read('components/ProgramFeedPage.jsx');
  assert.match(src, /createProgramStage\(/);
  assert.match(src, /START_RECORDING/);
  assert.match(src, /END_RECORDING/);
  assert.match(src, /isPerformerIdentity\(participant\?\.identity\)/, 'the artists\' sound and nothing else');
  assert.match(src, /adaptiveStream: false/, 'every camera kept sharp here, where the cut is made');
  // The only words in it are for a person who opens the address by hand.
  const drawn = src.slice(src.indexOf('useEffect(() => {'), src.indexOf('if (!url || !token) {\n    return'));
  assert.doesNotMatch(drawn, /textContent|innerText|innerHTML/);
  assert.match(read('lib/siteGate.js'), /'\/egress'/, 'and the site gate leaves the recorder\'s pages open');
});

// Korey, 2 Dec, points 2 and 3: "Changing looks for camera feeds did not
// work." "Manual controls does not work on mobile or desktop."
// What is on air is now one fact, kept by the server (lib/program.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_PROGRAM, normaliseProgram, applyProgramChange, programNote, readProgramNote, newerProgram, lookFor, lookIsOn, cleanTransition, MAX_TRANSITION_MS,
} from '../lib/program.js';
import { seatVerdict, cleanDevice, deviceOfMetadata } from '../lib/performerSeat.js';
import { rigFromRoom, cutAvailability } from '../lib/liveCuts.js';
import { parseRoomState, onAirCamera } from '../lib/player/liveRoomRules.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const NOW = 1_800_000_000_000;

test('nothing stored is the main camera, cut to, on Auto, with no look', () => {
  for (const raw of [null, undefined, {}, 'nonsense', { cut: 'drone', mode: 'sideways', looks: { main: { lut: 'not-a-look' } }, seq: -4 }]) {
    const p = normaliseProgram(raw);
    assert.equal(p.cut, 'main'); assert.equal(p.mode, 'auto'); assert.deepEqual(p.looks, {}); assert.deepEqual(p.transition, { type: 'cut', durationMs: 0 }); assert.equal(p.seq, 0);
  }
  assert.equal(DEFAULT_PROGRAM.cut, 'main');
});

test('a person taking a camera puts it on air and takes over from the director', () => {
  const r = applyProgramChange(null, { take: 'close' }, { now: NOW, by: 'artist' });
  assert.equal(r.changed, true); assert.equal(r.cutChanged, true);
  assert.equal(r.program.cut, 'close'); assert.equal(r.program.mode, 'manual');
  assert.equal(r.program.seq, 1); assert.equal(r.program.cutSeq, 1); assert.equal(r.program.at, NOW); assert.equal(r.program.by, 'artist');
  // A controller is a person too.
  assert.equal(applyProgramChange(null, { take: 'side' }, { by: 'controller' }).program.mode, 'manual');
});

test('a cue or the director taking a camera leaves Auto alone', () => {
  const r = applyProgramChange(null, { take: 'close' }, { now: NOW, by: 'cue' });
  assert.equal(r.program.cut, 'close'); assert.equal(r.program.mode, 'auto');
  assert.equal(applyProgramChange(r.program, { take: 'main' }, { by: 'director' }).program.mode, 'auto');
});

test('Auto hands the cutting back, from wherever it was', () => {
  const manual = applyProgramChange(null, { take: 'side' }).program;
  const back = applyProgramChange(manual, { mode: 'auto' });
  assert.equal(back.program.mode, 'auto'); assert.equal(back.program.cut, 'side', 'the picture does not move');
  assert.equal(back.cutChanged, false);
  assert.equal(back.program.seq, manual.seq + 1);
});

test('the same button pressed twice is one change, and not an error', () => {
  const once = applyProgramChange(null, { take: 'close' }).program;
  const twice = applyProgramChange(once, { take: 'close' });
  assert.equal(twice.changed, false); assert.equal(twice.refused, null);
  assert.equal(twice.program.seq, once.seq, 'the count does not move when nothing did');
});

test('what cannot be done is refused in words and changes nothing', () => {
  const before = applyProgramChange(null, { take: 'close' }).program;
  for (const [change, words] of [
    [{ take: 'drone' }, /not a camera/],
    [{ mode: 'sideways' }, /Auto or Manual/],
    [{ look: { camera: 'main', lut: 'sparkle' } }, /not a look/],
    [{ look: { camera: 'broll', lut: 'mono' } }, /cannot be given a look/],
    [{ transition: { type: 'explode' } }, /not a transition/],
  ]) {
    const r = applyProgramChange(before, change);
    assert.equal(r.changed, false); assert.match(r.refused, words); assert.deepEqual(r.program, before);
  }
});

test('a look can be put on one camera, and the others keep theirs', () => {
  let p = applyProgramChange(null, { look: { camera: 'close', lut: 'mono', strength: 0.8 } }).program;
  assert.deepEqual(p.looks, { close: { lut: 'mono', strength: 0.8 } });
  assert.equal(p.mode, 'auto', 'choosing a look is not cutting');
  p = applyProgramChange(p, { look: { camera: 'main', lut: 'stage_warm' } }).program;
  assert.deepEqual(p.looks, { close: { lut: 'mono', strength: 0.8 }, main: { lut: 'stage_warm', strength: 1 } });
  const showLook = { lut: 'film', strength: 1 };
  assert.deepEqual(lookFor(p, 'close', showLook), { lut: 'mono', strength: 0.8 }, 'its own');
  assert.deepEqual(lookFor(p, 'side', showLook), showLook, 'a camera with none of its own has the show\'s');
  assert.deepEqual(lookFor(p, 'side', null), { lut: 'none', strength: 1 });
  assert.equal(lookIsOn(lookFor(p, 'side', null)), false);
  assert.equal(lookIsOn({ lut: 'mono', strength: 0 }), false, 'a look at nought is no look');
  assert.equal(lookIsOn({ lut: 'mono', strength: 0.5 }), true);
});

test('a look for every camera clears each camera\'s own, and is the show\'s look', () => {
  const some = applyProgramChange(null, { look: { camera: 'close', lut: 'mono' } }).program;
  const all = applyProgramChange(some, { look: { camera: 'all', lut: 'punch', strength: 1 } });
  assert.deepEqual(all.program.looks, {});
  assert.deepEqual(all.showLook, { lut: 'punch', strength: 1 }, 'handed back so shows.look, which the recorder draws, is kept in step');
  assert.equal(all.changed, true);
  // The old look sheet sent no camera at all: that is every camera.
  assert.deepEqual(applyProgramChange(null, { look: { lut: 'film' } }).showLook, { lut: 'film', strength: 1 });
});

test('a transition is a known kind and never longer than two seconds', () => {
  assert.deepEqual(applyProgramChange(null, { transition: { type: 'fade' } }).program.transition, { type: 'fade', durationMs: 350 }, 'its usual length when none is given');
  assert.deepEqual(cleanTransition({ type: 'fade', durationMs: 99_999 }), { type: 'fade', durationMs: MAX_TRANSITION_MS });
  assert.deepEqual(cleanTransition({ type: 'cut', durationMs: 500 }), { type: 'cut', durationMs: 0 }, 'a cut has no length');
  assert.deepEqual(cleanTransition(null), { type: 'cut', durationMs: 0 });
});

test('several changes at once are one change', () => {
  const r = applyProgramChange(null, { take: 'side', look: { camera: 'side', lut: 'club_cool' }, transition: { type: 'fade', durationMs: 400 } }, { now: NOW });
  assert.equal(r.program.seq, 1);
  assert.equal(r.program.cut, 'side'); assert.deepEqual(r.program.looks.side, { lut: 'club_cool', strength: 1 }); assert.equal(r.program.transition.type, 'fade');
});

test('the room is told everything a screen needs, and an old app still reads the camera', () => {
  const p = applyProgramChange(null, { take: 'close', look: { camera: 'close', lut: 'mono' }, transition: { type: 'fade' } }, { now: NOW }).program;
  const note = programNote(p, { versusView: 'conversation', showLook: { lut: 'film', strength: 0.7 } });
  const raw = JSON.parse(note);
  assert.equal(raw.cut, 'close'); assert.equal(raw.versusView, 'conversation');
  const back = readProgramNote(note);
  assert.equal(back.cut, 'close'); assert.equal(back.mode, 'manual'); assert.equal(back.seq, 1); assert.equal(back.at, NOW);
  assert.deepEqual(back.looks, { close: { lut: 'mono', strength: 1 } });
  assert.deepEqual(back.look, { lut: 'film', strength: 0.7 });
  assert.deepEqual(back.transition, { type: 'fade', durationMs: 350 });
  assert.ok(note.length < 400, `the note stays small (${note.length} characters)`);
  // The plain case carries nothing it does not need.
  const plain = JSON.parse(programNote(null, {}));
  assert.equal(plain.looks, undefined); assert.equal(plain.look, undefined); assert.equal(plain.transition, undefined);
  // The viewer's screen reads it through the rules it always used.
  assert.equal(parseRoomState(note).cut, 'close');
  assert.deepEqual(parseRoomState(note).looks, { close: { lut: 'mono', strength: 1 } });
});

test('the newest reading of the programme wins, whichever way it arrived', () => {
  const one = applyProgramChange(null, { take: 'close' }).program;
  const two = applyProgramChange(one, { take: 'main' }).program;
  assert.equal(newerProgram(two, one), two, 'a late heartbeat does not undo a cut');
  assert.equal(newerProgram(one, two), two);
  assert.equal(newerProgram(null, one), one);
  assert.equal(newerProgram(one, null), one);
  // The server's answer to my own change has the count I guessed: it is believed.
  const server = { ...two, by: 'controller' };
  assert.equal(newerProgram(two, server), server);
});

test('a cut to a camera that has gone is never a black screen', () => {
  const main = { identity: 'contestant-a-1' };
  const p = applyProgramChange(null, { take: 'close' }).program;
  assert.equal(onAirCamera([main], { cut: p.cut, slot: 'a' }), main, 'the programme says Close, the close camera is not there, the main camera is shown');
});

// ── the Cuts sheet offers what is really there ───────────────────────
test('in the room, the room says which cameras can be cut to', () => {
  // The console opened knowing only the phone. A close camera joined afterwards.
  const rig = rigFromRoom({ }, { main: true, close: true });
  assert.deepEqual(rig, { main: { live: true }, close: { live: true } });
  const rows = cutAvailability({ cameras: rig, brollCount: 0 });
  assert.equal(rows.find((r) => r.role === 'close').available, true, 'a camera added after the console opened can be cut to');
  // One the server knew about has stopped sending.
  const gone = rigFromRoom({ main: { live: true }, side: { live: true, pairingId: 'p1' } }, { main: true });
  assert.deepEqual(gone.side, { live: false, pairingId: 'p1' });
  assert.match(cutAvailability({ cameras: gone }).find((r) => r.role === 'side').why, /stopped sending/);
  assert.equal(gone.close, undefined, 'and one nobody has paired is simply not there');
});

test('out of the room, the server\'s list is all there is', () => {
  const server = { main: { live: true }, close: { live: true } };
  assert.deepEqual(rigFromRoom(server, null), server);
  assert.deepEqual(rigFromRoom(null, null), {});
});

// ── one performer per artist ─────────────────────────────────────────
test('the first device into a show takes the seat', () => {
  assert.deepEqual(seatVerdict({ present: [], slot: 'a', device: 'app-phone01' }), { allow: true, remove: [], reason: null });
  // Cameras on stands and viewers are not performers.
  assert.equal(seatVerdict({ present: [{ identity: 'camfeed-a-close-9', device: null }, { identity: 'viewer-x-1', device: null }], slot: 'a', device: 'web-laptop1' }).allow, true);
  // The other artist of a Versus show is in the other seat.
  assert.equal(seatVerdict({ present: [{ identity: 'contestant-b-7', device: 'app-other01' }], slot: 'a', device: 'web-laptop1' }).allow, true);
});

test('a second device of the same artist is told the seat is taken', () => {
  const present = [{ identity: 'contestant-a-1', device: 'app-phone01' }];
  const v = seatVerdict({ present, slot: 'a', device: 'web-laptop1' });
  assert.equal(v.allow, false);
  assert.match(v.reason, /already running on another device/);
  assert.deepEqual(v.remove, []);
  // The phone is from before this rule and sent no name: it still holds the seat.
  assert.equal(seatVerdict({ present: [{ identity: 'contestant-a-1', device: null }], slot: 'a', device: 'web-laptop1' }).allow, false);
});

test('the same device coming back is let in, and what it left behind is cleared', () => {
  const present = [{ identity: 'contestant-a-1', device: 'app-phone01' }];
  assert.deepEqual(seatVerdict({ present, slot: 'a', device: 'app-phone01' }), { allow: true, remove: ['contestant-a-1'], reason: null });
});

test('taking over moves the show to this device', () => {
  const present = [{ identity: 'contestant-a-1', device: 'app-phone01' }];
  assert.deepEqual(seatVerdict({ present, slot: 'a', device: 'web-laptop1', takeover: true }), { allow: true, remove: ['contestant-a-1'], reason: null });
});

test('an app too old to name itself is never locked out of its own show', () => {
  const present = [{ identity: 'contestant-a-1', device: 'web-laptop1' }];
  assert.equal(seatVerdict({ present, slot: 'a', device: null }).allow, true);
});

test('a device name is short and plain, or it is not a name', () => {
  assert.equal(cleanDevice('app-m5x2-abcdef1234'), 'app-m5x2-abcdef1234');
  assert.equal(cleanDevice('a<b>c"d'), null, 'too short once cleaned');
  assert.equal(cleanDevice('x'.repeat(200)).length, 48);
  assert.equal(cleanDevice(42), null);
  assert.equal(deviceOfMetadata('{"device":"web-abc12345"}'), 'web-abc12345');
  assert.equal(deviceOfMetadata('not json'), null);
  assert.equal(deviceOfMetadata(''), null);
});

// ── the routes and the screens use them ──────────────────────────────
test('a heartbeat no longer says what is on air', () => {
  const tick = read('app/api/artist/shows/[id]/tick/route.js');
  assert.match(tick, /let program = normaliseProgram\(show\.program\)/);
  assert.match(tick, /if \(body\.v !== 2 && CUT_ROLES\.includes\(body\.cut\)\)/, 'only an app from before 2 Dec cuts from a heartbeat');
  assert.match(tick, /pushRoomState\(show\.room_name, \{ program, versusView: show\.versus_view, showLook: show\.look \|\| null, stageSound: show\.stage_sound \|\| null \}\)/);
  assert.doesNotMatch(tick, /pushRoomState\(show\.room_name, \{ cut,/, 'a heartbeat with no camera in it is not read as the main camera any more');
  // Both consoles say so.
  assert.match(read('native/app/artist/console/[id].js'), /body: \{ v: 2, healthy: \{ a: true, b: true \}, audio: /);
  assert.match(read('components/artist/ConsoleScreen.jsx'), /body: \{ v: 2, healthy:/);
});

test('a change goes to the server, is saved, and the room is told before the answer', () => {
  const route = read('app/api/artist/shows/[id]/program/route.js');
  assert.match(route, /verifyArtistAuth\(request\)/);
  assert.match(route, /loadOwnedShow\(admin, params\.id, auth\.user\.id\)/, 'only the artist of the show');
  assert.match(route, /applyProgramChange\(show\.program, change/);
  assert.match(route, /await pushRoomState\(show\.room_name, \{ program: result\.program, versusView: show\.versus_view, showLook, stageSound: show\.stage_sound \|\| null, now: true \}\)/);
  assert.match(route, /if \(result\.showLook\) update\.look = result\.showLook;/, 'a look for the whole show is the recorder\'s look too');
  assert.match(route, /if \(show\.actual_ended_at\)/, 'nothing is changed on a show that has ended');
  // The look route tells the room as well.
  assert.match(read('app/api/artist/shows/[id]/look/route.js'), /pushRoomState\(show\.room_name/);
});

test('the phone asks the programme, and offers the cameras that are in the room', () => {
  const c = read('native/app/artist/console/[id].js');
  assert.match(c, /useProgram\(\{/);
  assert.match(c, /change\(\{ take: r\.role \}\)/);
  assert.match(c, /change\(\{ mode: 'auto' \}\)/);
  assert.match(c, /change\(\{ look: \{ camera: lookCamera, \.\.\.look \} \}\)/, 'a look is for the camera chosen in the sheet');
  assert.doesNotMatch(c, /setCut\(|setMode\(/, 'the screen holds no camera of its own to disagree with the server');
  const hook = read('native/src/useProgram.js');
  assert.match(hook, /room\.on\('roomMetadataChanged', read\)/, 'it hears a change made anywhere else');
  assert.match(hook, /programRef\.current = before; setProgram\(before\);/, 'a change that did not take is put back');
});

test('one performer per artist is asked of the room, and a failure to ask never stops a show', () => {
  const join = read('app/api/performer/join-show/route.js');
  assert.match(join, /seatVerdict\(\{ present, slot, device, takeover: takeover === true \}\)/);
  assert.match(join, /status: 409/);
  assert.match(join, /seat check failed, letting them in/);
  assert.match(read('native/src/ownCamera.js'), /body: \{ show_id: showId, device, takeover \}/);
  assert.match(read('lib/artistPublish.js'), /device: browserDevice\(\), takeover/);
});

test('the migration adds one column and changes no row', () => {
  const up = read('supabase/migrations/20261202110000_shows_program.sql');
  assert.match(up, /alter table public\.shows add column if not exists program jsonb;/);
  assert.match(up, /notify pgrst, 'reload schema';/);
  assert.doesNotMatch(up, /\bupdate\b[^\n]*\bshows\b/i);
  const down = read('supabase/rollbacks/20261202110000_shows_program.sql');
  assert.match(down, /alter table public\.shows drop column if exists program;/);
});

// ── the website draws it (lib/player/programStage.js) ────────────────
// The drawing itself is walked in a real browser, frame by frame, by
// scripts/screen-harness/liveroom/run.mjs. These hold the wiring.
test('the website keeps every camera playing and cuts by changing which is on top', () => {
  const stage = read('lib/player/programStage.js');
  assert.match(stage, /c\.track\.attach\(video\)/, 'a camera is attached once, when it appears');
  assert.doesNotMatch(stage, /srcObject\s*=/, 'and no <video> is ever handed a different camera');
  assert.match(stage, /if \(ready\(feeds\.get\(L\.identity\)\.video\)\) \{ take\(i, L\.identity, L\.look, now\); return; \}/, 'a cut goes to a camera that already has a picture');
  assert.match(stage, /s\.waitingFor = L\.identity/, 'and waits, on the camera already on air, for one that does not');
  assert.match(stage, /WAIT_FOR_FIRST_FRAME_MS/);
  assert.match(stage, /createLutPass\(canvas\)/, 'looks are the recorder\'s own GPU pass');
  assert.match(stage, /renderTransition\(/, 'transitions are the recorder\'s own drawing');
  assert.match(stage, /if \(!pass\) \{ noGl = true; return null; \}/, 'no WebGL means no looks, never no picture');

  // Since 2 December (15:00) the place every camera is kept playing is
  // the page that composes the final product, not each viewer's screen
  // (tests/program-feed.test.mjs). A viewer's player draws one picture.
  const composer = read('components/ProgramFeedPage.jsx');
  assert.match(composer, /createProgramStage\(/);
  assert.match(composer, /look: lookFor\(state, roles\.get\(L\.camera\.identity\) \|\| roleOfIdentity\(L\.camera\.identity\), state\.look \|\| null\)/, 'each picture has its own camera\'s look');
  assert.match(composer, /transition: state\.transition/);
  assert.match(composer, /new Room\(\{ adaptiveStream: false, dynacast: false \}\)/, 'cameras not on air are kept arriving, so a cut opens sharp');
  assert.match(read('lib/player/liveRoom.js'), /createProgramStage\(/, 'and a viewer\'s screen holds its picture on the same stage');
  // The fallback (one camera at a time) still carries the look and the transition.
  const session = read('lib/player/feedSession.js');
  assert.match(session, /look: lookFor\(note, roles\.get\(L\.camera\.identity\) \|\| roleOfIdentity\(L\.camera\.identity\), showLook\)/);
  assert.match(session, /transition = st\.note\.transition/);
});

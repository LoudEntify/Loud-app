// tests/studio-board.test.mjs — the studio board on the website.
//
// Korey, 8 Dec 2026: "on the web app, the default setting is that the web
// app user is the controller unless otherwise assigned. So when the user
// finishes Kit check and moves into the studio, the board they see is the
// controller board ... from one dashboard. Separated by functions, e.g.
// video feeds one section of the screen, techniques, audio etc."
//
// The board is walked in a real browser against a stand-in room
// (scripts/screen-harness/liveroom/studio-run.mjs) and in the artist
// end-to-end suite. This file holds the rules and the shape.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BOARD_SECTIONS, BOARD_KEYS, BOARD_WIDE_PX, sectionsFor, boardLayout, boardPart, directorLine, clock } from '../lib/board/sections.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const board = strip(read('components/artist/StudioBoard.jsx'));

test('one dashboard, separated by function, in the order a controller looks', () => {
  assert.deepEqual(BOARD_KEYS, ['picture', 'stage', 'direction', 'techniques', 'colour', 'sound', 'prompts', 'devices', 'audience']);
  assert.deepEqual(sectionsFor({ versus: false }).map((x) => x.key), ['picture', 'direction', 'techniques', 'colour', 'sound', 'prompts', 'devices', 'audience'], 'a solo show has no Stage section');
  assert.equal(sectionsFor({ versus: true }).length, 9);
  for (const s of BOARD_SECTIONS) {
    assert.ok(s.title && s.hint, `${s.key} says what it is for`);
    assert.ok(board.includes(`<Section id="${s.key}"`), `the ${s.key} section is drawn`);
  }
});

test('a wide window gives the picture its own column; a narrow one is one column with buttons to jump', () => {
  assert.equal(boardLayout(1366), 'wide');
  assert.equal(boardLayout(BOARD_WIDE_PX), 'wide');
  assert.equal(boardLayout(BOARD_WIDE_PX - 1), 'stacked');
  assert.equal(boardLayout(390), 'stacked');
  assert.equal(boardLayout(undefined), 'stacked');
  assert.match(board, /layout === 'stacked' \? \(\s*<nav className="v-board-jump"/);
});

test('this computer\'s part: the controller always, the performer too unless another device is performing', () => {
  assert.equal(boardPart({ live: true, publishing: true }).part, 'performer');
  assert.match(boardPart({ live: true, publishing: true }).line, /main camera and your sound, and is the controller/);
  assert.equal(boardPart({ live: true, publishing: false, elsewhere: true }).part, 'controller');
  assert.match(boardPart({ live: true, elsewhere: true }).line, /sends no picture and no sound/);
  assert.equal(boardPart({ live: false }).part, 'waiting');
  assert.equal(boardPart({ live: true, publishing: false }).part, 'joining');
  assert.equal(boardPart({ live: false, elsewhere: true }).part, 'controller', 'a phone already performing makes this the controller even before the board hears the show is live');
  assert.equal(boardPart().part, 'waiting');
});

test('who is cutting is always said', () => {
  // Since 20 Dec who cuts is chosen for each performance, and between performances nobody is asked to (lib/program.js).
  const on = (direction, mode) => ({ mode, perf: { on: true, n: 1, since: 1, until: 0, direction } });
  assert.match(directorLine(on('manual', 'manual')), /^You are cutting this performance/);
  assert.match(directorLine(on('auto', 'auto')), /^The director is cutting this performance/);
  assert.match(directorLine(on('auto', 'auto'), { cameras: 1 }), /add a second/);
  assert.match(directorLine(on('cue', 'auto')), /^Your saved cuts are cutting/);
  assert.match(directorLine(on('cue', 'manual')), /Press Auto to hand it back to your saved cuts/);
  assert.match(directorLine({ mode: 'auto' }), /^Tap Perform when a song starts/);
  assert.match(directorLine(null), /^Tap Perform/);
});

test('the clock', () => {
  assert.equal(clock(0), '0:00');
  assert.equal(clock(727000), '12:07');
  assert.equal(clock(3750000), '1:02:30');
  assert.equal(clock(-5), '0:00');
  assert.equal(clock(undefined), '0:00');
});

test('everything on air goes through the one route the phone uses, as the controller', () => {
  const hook = strip(read('lib/board/useProgramme.js'));
  assert.match(hook, /api\(`\/api\/artist\/shows\/\$\{showId\}\/program`, \{ method: 'POST'/);
  assert.match(hook, /by = 'controller'/);
  assert.match(hook, /ref\.current = before; setProgram\(before\);/, 'a change the server refused is put back');
  assert.match(hook, /newerProgram\(cur, normaliseProgram\(incoming\)\)/, 'a late answer never undoes a later cut');
  assert.doesNotMatch(board, /shows\/\$\{showId\}\/look/, 'the board does not use the old show-level look route');
});

test('the board watches the room and sends nothing through that connection; performing is the publishing hook\'s', () => {
  const room = strip(read('lib/board/useShowRoom.js'));
  assert.doesNotMatch(room, /publishTrack|setCameraEnabled|setMicrophoneEnabled/);
  assert.match(room, /Math\.min\(8000, 500 \* 2 \*\* Math\.min\(attempt\+\+, 4\)\)/, 'it never stops trying to reconnect');
  assert.match(board, /useArtistPublish\(\{ showId, accessToken, enabled: Boolean\(show\?\.actual_started_at\) \}\)/);
  assert.match(board, /publish\.elsewhere \? <button[^>]*onClick=\{publish\.takeOver\}/, 'when a phone is performing, this computer can take the show over, and only when asked');
  const head = board.slice(board.indexOf('<header className="v-board-head">'), board.indexOf('</header>', board.indexOf('<header className="v-board-head">')));
  assert.doesNotMatch(head, /publish-status|describePublishing/, 'nothing that comes and goes sits beside End show: it would move the button from under a held finger');
});

test('the show never stops for the board: End show is a hold, a tap does nothing, and no check gates Go live', () => {
  assert.match(board, /HOLD_TO_END_MS = 1500/);
  assert.match(board, /data-testid="end-show"/);
  assert.doesNotMatch(board, /data-testid="end-show"[^>]*onClick/, 'no click handler on End show');
  assert.match(board, /data-testid="go-live-now"/);
  assert.match(board, /slatedAt - now <= 0\) goLive\(\)/, 'the show starts on its own at its time');
});

test('every show opens the board; a Versus has its Stage section with the controls two artists share', async () => {
  const entry = read('components/artist/StudioEntry.jsx');
  assert.match(entry, /export const screenFor = \(\) => 'board';/);
  assert.match(read('app/artist/console/[id]/page.js'), /<StudioEntry showId=\{params\.id\} \/>/);
  assert.match(read('components/artist/KitCheckScreen.jsx'), /router\.push\(`\/artist\/console\/\$\{show\.id\}`\)/, 'Kit Check goes on into the studio');
  for (const id of ['versus-controls', 'conversation', 'perform', 'asking', 'stage-request', 'handover', 'not-yet']) assert.ok(board.includes(`data-testid="${id}"`), id);
  assert.match(board, /shows\/\$\{showId\}\/versus`/); assert.match(board, /shows\/\$\{showId\}\/stage-request`/);
  assert.match(board, /stageFor\(\{ cameras: roomCameras, mode: 'versus', view: versusView/, 'the picture is both artists, laid out as viewers get it');
  assert.match(board, /live && slot === 'a' \? \(\s*<button type="button" className="v-board-end"/, 'End show is the first artist\'s, as it was on the console');
  assert.match(board, /\(isVersus && slot !== 'a'\)\} data-testid="board-take"/, 'and so are the cuts between cameras');
});

test('the board\'s styles are its own and inside the live look', () => {
  const css = read('app/viewer.css');
  const block = css.slice(css.indexOf('The studio board (8 Dec)'));
  const loose = block.split('\n').filter((l) => /^\.v-board|^\.v-live\s*\{/.test(l));
  assert.deepEqual(loose, [], 'every rule starts with .v-live');
  assert.match(block, /\.v-live \.v-board-windows \{[^}]*100dvh/, 'the picture is sized so Take is on the first screen of a laptop');
  assert.match(block, /\.v-live \.v-board-chip \{[^}]*min-height: 44px/);
});

test('paired cameras follow the artist into the show when it is performed from the website', () => {
  assert.match(board, /action: 'migrate', show_id: showId/);
  assert.match(board, /if \(!live \|\| !accessToken\) return;/, 'only once the show is live');
  assert.match(board, /r\.state === 'connected' && r\.kind === 'camera' && !r\.inShow/, 'and again for a camera paired after it started');
});

test('two changes pressed one after the other both land: the route writes only on the programme it read, and the board sends in order', () => {
  // Found 13 Dec by the end-to-end suite: a transition chosen and Auto pressed straight after lost the transition.
  const route = readFileSync(new URL('../app/api/artist/shows/[id]/program/route.js', import.meta.url), 'utf8');
  assert.match(route, /Number\.isInteger\(base\?\.seq\) \? pending\.eq\('program->>seq', String\(base\.seq\)\) : pending\.is\('program', null\)/, 'written only if nobody changed it since it was read');
  assert.match(route, /for \(let attempt = 0; attempt < 4 && !wrote; attempt \+= 1\)/, 'and when somebody did, read again and make the change on top');
  assert.match(route, /result = applyProgramChange\(base, change, \{ now: Date\.now\(\), by \}\);/);
  const hook = readFileSync(new URL('../lib/board/useProgramme.js', import.meta.url), 'utf8');
  assert.match(hook, /const done = queue\.current\.then\(send, send\);/, 'one request at a time, in the order pressed');
  assert.match(hook, /if \(ref\.current === local\.program\) \{ ref\.current = before; setProgram\(before\); \}/, 'a failure puts back only its own press');
});

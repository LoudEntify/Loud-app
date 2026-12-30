// A show with three to ten artists (lib/pipeline/groupShow.js).
//
// Korey, 7 Dec 2026: ten artists in different places who take turns.
// Talking: all of them in a matrix like a meeting, "big enough to be
// seen and all on one page". Performing: "one main stage with the main
// performer on it and the other artists as video thumbnails". Control:
// "a button for performing with a sub-option to choose the performer,
// and another for talking".
// Korey, 29 Dec: "Can we create the multi participant show path?"
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GROUP_SLOTS, GROUP_MIN, GROUP_MAX, GROUP_VIEWS, seatsFor, groupSize, isGroupShow, seatOnStage, stageViewFor, decideGroupStage, decideGroupSound, stageRefusal, gridFor, groupLayout, fitWhole, THUMB_HEIGHT_SHARE } from '../lib/pipeline/groupShow.js';
import { composeLayout } from '../lib/pipeline/compositor.js';
import { performingSlot } from '../lib/pipeline/stageRequests.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const TALL = { w: 1080, h: 1920 };
const WIDE = { w: 1920, h: 1080 };
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inside = (r, f) => r.x >= 0 && r.y >= 0 && r.x + r.w <= f.w && r.y + r.h <= f.h;

test('seats: ten of them, the host first; a group is three to ten', () => {
  assert.deepEqual(GROUP_SLOTS, ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j']);
  assert.deepEqual([GROUP_MIN, GROUP_MAX], [3, 10]);
  assert.deepEqual(seatsFor(4), ['a', 'b', 'c', 'd']);
  assert.deepEqual(seatsFor(10), GROUP_SLOTS);
  assert.deepEqual(seatsFor(99), GROUP_SLOTS, 'never an eleventh');
  assert.deepEqual([groupSize(3), groupSize(10), groupSize(2), groupSize(11), groupSize(4.5), groupSize('x')], [3, 10, null, null, null, null], 'two is a Versus');
  assert.equal(isGroupShow({ performance_mode: 'group' }), true);
  assert.equal(isGroupShow({ performance_mode: 'versus' }), false);
});

test('the stage is one fact: talking, or one seat performing, in the column a Versus already uses', () => {
  assert.equal(GROUP_VIEWS.length, 11);
  assert.equal(stageViewFor('e'), 'e_performing');
  assert.deepEqual(['conversation', 'a_performing', 'j_performing', 'k_performing', 'both', null].map(seatOnStage), [null, 'a', 'j', null, null, null]);
  // Seats a and b mean what they mean in a Versus, so nothing that reads the stage has two vocabularies.
  assert.equal(performingSlot('a_performing'), seatOnStage('a_performing'));
  assert.equal(performingSlot('b_performing'), seatOnStage('b_performing'));
  const sql = read('supabase/migrations/20261229200000_group_shows.sql');
  for (const v of GROUP_VIEWS) assert.ok(sql.includes(`'${v}'`), `the database allows ${v}`);
  for (const s of GROUP_SLOTS) assert.ok(new RegExp(`slot in \\([^)]*'${s}'`).test(sql), `seat ${s}`);
});

test('the host chooses who performs, and calls everybody back to talk', () => {
  const taken = ['a', 'b', 'c', 'e'];
  assert.deepEqual(decideGroupStage({ currentView: 'conversation', by: 'a', action: 'perform', target: 'c', taken }), { kind: 'set_view', view: 'c_performing' });
  assert.deepEqual(decideGroupStage({ currentView: 'c_performing', by: 'a', action: 'perform', target: 'e', taken }), { kind: 'set_view', view: 'e_performing' }, 'straight from one performer to the next');
  assert.deepEqual(decideGroupStage({ currentView: 'conversation', by: 'a', action: 'perform', taken }), { kind: 'set_view', view: 'a_performing' }, 'with nobody named, the host performs');
  assert.deepEqual(decideGroupStage({ currentView: 'e_performing', by: 'a', action: 'talk', taken }), { kind: 'set_view', view: 'conversation' });
  assert.deepEqual(decideGroupStage({ currentView: 'e_performing', by: 'a', action: 'perform', target: 'e', taken }), { kind: 'noop', reason: 'already_on_stage' });
  assert.deepEqual(decideGroupStage({ currentView: 'conversation', by: 'a', action: 'talk', taken }), { kind: 'noop', reason: 'already_talking' });
  assert.deepEqual(decideGroupStage({ currentView: 'conversation', by: 'a', action: 'perform', target: 'd', taken }), { kind: 'refused', reason: 'seat_empty' }, 'an invite nobody accepted cannot perform');
  assert.deepEqual(decideGroupStage({ currentView: 'conversation', by: 'a', action: 'perform', target: 'k', taken }), { kind: 'refused', reason: 'no_such_seat' });
  assert.deepEqual(decideGroupStage({ currentView: 'conversation', by: 'a', action: 'dance', taken }), { kind: 'noop', reason: 'unknown_action' });
});

test('a guest cannot take the stage or move anybody, and can always leave it', () => {
  const taken = ['a', 'b', 'c'];
  assert.deepEqual(decideGroupStage({ currentView: 'conversation', by: 'b', action: 'perform', target: 'b', taken }), { kind: 'refused', reason: 'host_only' });
  assert.deepEqual(decideGroupStage({ currentView: 'conversation', by: 'b', action: 'perform', target: 'c', taken }), { kind: 'refused', reason: 'host_only' });
  assert.deepEqual(decideGroupStage({ currentView: 'c_performing', by: 'b', action: 'talk', taken }), { kind: 'refused', reason: 'host_only' }, 'not somebody else off the stage');
  assert.deepEqual(decideGroupStage({ currentView: 'b_performing', by: 'b', action: 'talk', taken }), { kind: 'set_view', view: 'conversation' }, 'their own turn, yes');
  // Somebody who holds no seat can do nothing, whatever they send.
  for (const by of ['d', 'k', null, undefined, 'a_performing']) assert.deepEqual(decideGroupStage({ currentView: 'conversation', by, action: 'perform', target: 'a', taken }), { kind: 'refused', reason: 'not_in_show' });
  assert.deepEqual(decideGroupStage({ currentView: 'a_performing', by: 'a', action: 'talk', taken: ['b', 'c'] }), { kind: 'refused', reason: 'not_in_show' }, 'even seat a, if seat a is not taken');
  assert.equal(stageRefusal('host_only'), 'The host chooses who performs.');
  assert.equal(stageRefusal('seat_empty'), 'Nobody has taken that seat yet.');
  assert.equal(stageRefusal('anything else'), 'That could not be done.');
});

test('talking: the grid for each number of artists, tall frame and wide', () => {
  const grid = (n, f) => { const g = gridFor(n, f.w, f.h); return `${g.cols}x${g.rows}`; };
  assert.deepEqual([2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => grid(n, TALL)), ['1x2', '2x2', '2x2', '2x3', '2x3', '3x3', '3x3', '3x3', '3x4']);
  assert.deepEqual([2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => grid(n, WIDE)), ['2x1', '2x2', '2x2', '3x2', '3x2', '3x3', '3x3', '3x3', '4x3']);
  assert.equal(grid(1, TALL), '1x1');
});

test('talking: everybody is on one page, nobody under anybody, nothing outside the frame, for 2 to 10 in both shapes', () => {
  for (const f of [TALL, WIDE]) {
    for (let n = 2; n <= 10; n += 1) {
      const present = seatsFor(n);
      const lay = groupLayout({ view: 'conversation', present, ...f });
      assert.equal(lay.view, 'conversation');
      assert.deepEqual(lay.layers.map((l) => l.slot), present, `${n}: every artist, in seat order`);
      assert.ok(lay.layers.every((l) => l.role === 'cell' && l.label && inside(l.rect, f)), `${n}: inside the frame`);
      for (let i = 0; i < n; i += 1) for (let j = i + 1; j < n; j += 1) assert.ok(!overlap(lay.layers[i].rect, lay.layers[j].rect), `${n}: ${present[i]} and ${present[j]} do not overlap`);
      // Every tile is the frame's own shape, so a camera held the way the show is fills it with nothing cut.
      for (const l of lay.layers) assert.ok(Math.abs(l.rect.w / l.rect.h - f.w / f.h) < 0.01, `${n}: a tile keeps the frame's shape`);
      // "Big enough to be seen": even ten get a tile a quarter of the frame's long side.
      assert.ok(Math.max(lay.layers[0].rect.w, lay.layers[0].rect.h) >= Math.max(f.w, f.h) / 4 - 1, `${n}: big enough to be seen`);
      // The block of tiles is centred.
      const xs = lay.layers.map((l) => l.rect.x); const ys = lay.layers.map((l) => l.rect.y);
      const top = Math.min(...ys); const bottom = f.h - Math.max(...lay.layers.map((l) => l.rect.y + l.rect.h));
      assert.ok(Math.abs(top - bottom) <= 1, `${n}: centred top to bottom`);
      const firstRow = lay.layers.filter((l) => l.rect.y === top);
      assert.ok(Math.abs(Math.min(...xs) - (f.w - Math.max(...firstRow.map((l) => l.rect.x + l.rect.w)))) <= 1, `${n}: centred side to side`);
    }
  }
  const ten = groupLayout({ view: 'conversation', present: seatsFor(10), ...TALL });
  assert.deepEqual(ten.grid, { cols: 3, rows: 4 });
  assert.deepEqual(ten.layers[0].rect, { x: 135, y: 0, w: 270, h: 480 });
  assert.deepEqual(ten.layers[9].rect, { x: 405, y: 1440, w: 270, h: 480 }, 'the tenth alone on the last row, in the middle');
  const three = groupLayout({ view: 'conversation', present: ['a', 'b', 'c'], ...TALL });
  assert.deepEqual(three.layers.map((l) => l.rect), [{ x: 0, y: 0, w: 540, h: 960 }, { x: 540, y: 0, w: 540, h: 960 }, { x: 270, y: 960, w: 540, h: 960 }], 'three: two above, one centred below, each the frame\'s own shape');
});

test('performing: a main screen with the thumbnails below it, never over it, in both frame shapes', () => {
  // Korey, 30 Dec: "Lets use a main screen with thumbnails below. We would have those for portrait and landscape."
  for (const f of [TALL, WIDE]) {
    for (let n = 2; n <= 10; n += 1) {
      const present = n >= 3 ? seatsFor(n) : ['a', 'c'];
      const lay = groupLayout({ view: 'c_performing', present, ...f });
      const [main, ...thumbs] = lay.layers;
      assert.deepEqual([main.slot, main.role, lay.view], ['c', 'stage', 'c_performing']);
      assert.deepEqual([main.rect.x, main.rect.y, main.rect.w], [0, 0, f.w], `${n}: the main screen runs the width of the frame from the top`);
      assert.equal(thumbs.length, present.length - 1);
      assert.ok(thumbs.every((t) => t.role === 'thumb' && t.slot !== 'c' && inside(t.rect, f)));
      assert.equal(new Set(thumbs.map((t) => t.rect.y)).size, 1, `${n}: one row`);
      // Below, not over: every thumbnail starts under the main screen's bottom edge, with a margin.
      for (const t of thumbs) assert.ok(t.rect.y >= main.rect.y + main.rect.h + 10, `${n}: nothing is drawn over the performer`);
      for (let i = 1; i < thumbs.length; i += 1) assert.ok(thumbs[i].rect.x >= thumbs[i - 1].rect.x + thumbs[i - 1].rect.w, `${n}: side by side`);
      for (const t of thumbs) assert.ok(Math.abs(t.rect.w / t.rect.h - f.w / f.h) < 0.02, `${n}: a thumbnail box keeps the frame's shape`);
      // Centred under the main screen.
      const left = thumbs[0].rect.x; const right = f.w - (thumbs[thumbs.length - 1].rect.x + thumbs[thumbs.length - 1].rect.w);
      assert.ok(Math.abs(left - right) <= 1, `${n}: the row is centred`);
      // The main screen keeps most of the frame, and is the same size however many are in the row.
      assert.ok(main.rect.h >= f.h * 0.8, `${n}: the performer keeps at least four fifths of the height`);
      assert.equal(main.rect.h, groupLayout({ view: 'c_performing', present: seatsFor(10), ...f }).layers[0].rect.h, `${n}: the main screen does not change size with the number of artists`);
    }
  }
  const few = groupLayout({ view: 'a_performing', present: ['a', 'b', 'c'], ...TALL }).layers.slice(1);
  assert.equal(few[0].rect.h, Math.round(1920 * THUMB_HEIGHT_SHARE), 'with room to spare a thumbnail is its full size');
  const nine = groupLayout({ view: 'a_performing', present: seatsFor(10), ...TALL }).layers.slice(1);
  assert.equal(nine.length, 9);
  assert.ok(nine[0].rect.w >= 95 && nine[0].rect.w < few[0].rect.w, 'nine share the row: smaller, still a picture (about a tenth of the width)');
  assert.deepEqual(nine.map((t) => t.slot), ['b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'], 'in seat order');
  // A performer with nobody else there has the whole frame.
  assert.deepEqual(groupLayout({ view: 'b_performing', present: ['b'], ...TALL }).layers, [{ slot: 'b', rect: { x: 0, y: 0, w: 1080, h: 1920 }, role: 'stage', label: true }]);
});

test('a camera held either way is fitted whole: never cut, never squeezed, bars where it does not reach', () => {
  // Korey, 30 Dec: "the reorientation should not cut out any detail instead it should fit to frame ...
  // fit to frame does not mean squeeze ... We can use aspect ratio bars based on the app theme."
  const main = groupLayout({ view: 'a_performing', present: seatsFor(5), ...TALL }).layers[0].rect;
  for (const [name, aspect] of [['held upright', 9 / 16], ['turned on its side', 16 / 9], ['an old 4:3 webcam', 4 / 3], ['square', 1]]) {
    const p = fitWhole(main, aspect);
    assert.ok(p.x >= main.x - 0.01 && p.y >= main.y - 0.01 && p.x + p.w <= main.x + main.w + 0.01 && p.y + p.h <= main.y + main.h + 0.01, `${name}: all of it is inside the main screen`);
    assert.ok(Math.abs(p.w / p.h - aspect) < 1e-9, `${name}: its own shape, not squeezed`);
    assert.ok(Math.abs(p.w - main.w) < 0.01 || Math.abs(p.h - main.h) < 0.01, `${name}: as large as it goes`);
    assert.ok(Math.abs((p.x - main.x) - (main.x + main.w - p.x - p.w)) < 0.01 && Math.abs((p.y - main.y) - (main.y + main.h - p.y - p.h)) < 0.01, `${name}: centred, equal bars`);
  }
  // Upright in a tall show: nearly all of the main screen. On its side: the full width, bars above and below.
  const up = fitWhole(main, 9 / 16); const side = fitWhole(main, 16 / 9);
  assert.ok(up.h === main.h && up.w / main.w > 0.8);
  assert.ok(side.w === main.w && Math.round(side.h) === 608);
  // An unreadable shape is treated as the box's own, not as zero.
  assert.deepEqual(fitWhole({ x: 0, y: 0, w: 100, h: 50 }, NaN), { x: 0, y: 0, w: 100, h: 50 });
  // The stage that draws it: every group role is fitted whole over the app's navy; nothing else changed its fit.
  const stage = read('lib/player/programStage.js');
  assert.match(stage, /const fitOf = \(L\) => \(isInset\(L\.role\) \? 'cover' : isGroupRole\(L\.role\) \? 'contain' : fitNow\);/);
  assert.match(stage, /backdrop\.style\.display = asked\.some\(\(L\) => isGroupRole\(L\.role\)\) \? 'block' : 'none'/, 'a camera playing underneath cannot show through the bars');
  const lib = read('lib/pipeline/groupShow.js');
  assert.match(lib, /GROUP_BAR_COLOUR = '#011627'/, 'the bars are the app\'s navy');
  assert.match(read('lib/pipeline/compositor.js'), /const f = fitWhole\(r, sw \/ sh\);\s*ctx\.drawImage\(src, f\.x, f\.y, f\.w, f\.h\);/);
});

test('degrade, never stop: a performer whose picture drops, one artist left, nobody at all', () => {
  const gone = groupLayout({ view: 'c_performing', present: ['a', 'b', 'd'], ...TALL });
  assert.deepEqual([gone.view, gone.degraded, gone.layers.map((l) => `${l.slot}:${l.role}`)], ['conversation', 'performer_absent', ['a:cell', 'b:cell', 'd:cell']], 'the others go back to the grid; the stage itself is untouched and returns with the picture');
  const back = groupLayout({ view: 'c_performing', present: ['a', 'b', 'c', 'd'], ...TALL });
  assert.deepEqual([back.view, back.degraded, back.layers[0].slot], ['c_performing', undefined, 'c']);
  const alone = groupLayout({ view: 'conversation', present: ['d'], ...TALL });
  assert.deepEqual(alone.layers, [{ slot: 'd', rect: { x: 0, y: 0, w: 1080, h: 1920 }, role: 'stage', label: true }], 'one artist alone has the frame');
  assert.deepEqual(groupLayout({ view: 'b_performing', present: [], ...TALL }), { view: 'conversation', layers: [], degraded: 'nobody_present' });
  // A seat that is not a seat, and the same seat twice, do not draw.
  assert.deepEqual(groupLayout({ view: 'conversation', present: ['b', 'zz', 'b', 'a'], ...TALL }).layers.map((l) => l.slot), ['a', 'b']);
});

test('the composing page asks the one layout function, and solo and Versus are exactly as they were', () => {
  const g = composeLayout({ mode: 'group', view: 'b_performing', present: ['a', 'b', 'c', 'd'], orientation: 'portrait' });
  assert.deepEqual([g.w, g.h, g.view, g.layers.length, g.layers[0].slot, g.layers[0].role], [1080, 1920, 'b_performing', 4, 'b', 'stage']);
  assert.ok(g.logo && Number.isFinite(g.logo.h), 'the mark is burned in as on every show');
  assert.ok(!g.layers.some((l) => 'source' in l), 'each artist is their own picture: no camera cut inside a seat');
  const wide = composeLayout({ mode: 'group', view: 'conversation', present: seatsFor(10), orientation: 'landscape' });
  assert.deepEqual([wide.w, wide.h, wide.grid], [1920, 1080, { cols: 4, rows: 3 }]);
  assert.deepEqual(composeLayout({ mode: 'group', view: 'conversation' }).layers, [], 'nobody yet');
  // Unchanged.
  const solo = composeLayout({ mode: 'solo', cut: 'close' });
  assert.deepEqual([solo.view, solo.layers.length, solo.layers[0].source], ['solo', 1, 'close']);
  const versus = composeLayout({ mode: 'versus', view: 'a_performing' });
  assert.deepEqual(versus.layers.map((l) => `${l.slot}:${l.role}`), ['a:full', 'b:corner']);
  assert.deepEqual(composeLayout({ mode: 'versus', view: 'conversation' }).layers.map((l) => l.role), ['half', 'half']);
  assert.deepEqual(composeLayout({ mode: 'versus', view: 'e_performing' }).view, 'conversation', 'a Versus has no seat e');
});

// ── Piece 3: the page that composes the finished picture ──────────
import { stageFor } from '../lib/player/liveRoomRules.js';
import { soundOnAir } from '../lib/pipeline/groupShow.js';

const cam = (identity) => ({ identity, track: { sid: identity } });
const room = (seats) => seats.map((s) => cam(`contestant-${s}-1a2b3c4d`));

test('the composing page: a grid of the artists whose pictures are arriving, from the room itself', () => {
  const five = stageFor({ cameras: room(['a', 'b', 'c', 'd', 'e']), mode: 'group', view: 'conversation', orientation: 'portrait' });
  assert.deepEqual(five.map((l) => [l.slot, l.role, l.camera.identity]), [['a', 'cell', 'contestant-a-1a2b3c4d'], ['b', 'cell', 'contestant-b-1a2b3c4d'], ['c', 'cell', 'contestant-c-1a2b3c4d'], ['d', 'cell', 'contestant-d-1a2b3c4d'], ['e', 'cell', 'contestant-e-1a2b3c4d']]);
  assert.deepEqual(five[0].rect, { x: 1 / 6, y: 0, w: 1 / 3, h: 1 / 3 }, 'as shares of the frame, which is what the stage draws from');
  for (const l of five) assert.ok(l.rect.x >= 0 && l.rect.y >= 0 && l.rect.x + l.rect.w <= 1.0001 && l.rect.y + l.rect.h <= 1.0001);
  // Seats nobody has joined from are simply not drawn: h and j with nobody between.
  assert.deepEqual(stageFor({ cameras: room(['j', 'a', 'h']), mode: 'group', view: 'conversation', orientation: 'portrait' }).map((l) => l.slot), ['a', 'h', 'j']);
  // Wide show.
  assert.deepEqual(stageFor({ cameras: room(['a', 'b', 'c', 'd', 'e', 'f']), mode: 'group', view: 'conversation', orientation: 'landscape' })[5].rect, { x: 2 / 3, y: 0.5, w: 1 / 3, h: 1 / 3 });
});

test('the composing page: the performer full frame with the others as thumbnails; back to the grid if their picture drops', () => {
  const on = stageFor({ cameras: room(['a', 'b', 'c', 'd']), mode: 'group', view: 'c_performing', orientation: 'portrait' });
  assert.deepEqual(on.map((l) => `${l.slot}:${l.role}`), ['c:stage', 'a:thumb', 'b:thumb', 'd:thumb']);
  assert.deepEqual([on[0].rect.x, on[0].rect.y, on[0].rect.w], [0, 0, 1]);
  assert.ok(on[0].rect.h > 0.8 && on[0].rect.h < 0.9, 'the main screen stops above the thumbnails');
  assert.ok(on.slice(1).every((l) => l.rect.w < 0.2 && l.rect.y > on[0].rect.h), 'small, below the main screen');
  const dropped = stageFor({ cameras: room(['a', 'b', 'd']), mode: 'group', view: 'c_performing', orientation: 'portrait' });
  assert.deepEqual(dropped.map((l) => `${l.slot}:${l.role}`), ['a:cell', 'b:cell', 'd:cell']);
  assert.deepEqual(stageFor({ cameras: room(['d']), mode: 'group', view: 'conversation' }).map((l) => `${l.slot}:${l.role}`), ['d:stage'], 'one artist alone');
  assert.deepEqual(stageFor({ cameras: [], mode: 'group', view: 'conversation' }), [], 'nobody yet: nothing to draw, and the stream still starts');
  // An artist with a second camera on a stand is still one picture.
  const two = stageFor({ cameras: [...room(['a', 'b', 'c']), cam('camfeed-b-close-9f9f9f9f')], mode: 'group', view: 'conversation', orientation: 'portrait' });
  assert.deepEqual(two.map((l) => l.slot), ['a', 'b', 'c']);
  // Solo and Versus are drawn as before.
  assert.deepEqual(stageFor({ cameras: room(['a']), mode: 'solo' }).map((l) => l.role), ['full']);
  assert.deepEqual(stageFor({ cameras: room(['a', 'b']), mode: 'versus', view: 'a_performing' }).map((l) => `${l.slot}:${l.role}`), ['a:full', 'b:corner']);
});

test('sound in the finished programme: everybody while they talk, only the performer while one performs', () => {
  for (const slot of ['a', 'c', 'j']) assert.equal(soundOnAir({ mode: 'group', view: 'conversation', slot }), true);
  assert.deepEqual(['a', 'b', 'c', 'j', null].map((slot) => soundOnAir({ mode: 'group', view: 'c_performing', slot })), [false, false, true, false, false]);
  // The host has opened it for this performance (Korey, 30 Dec).
  assert.deepEqual(['a', 'b', 'c', 'j'].map((slot) => soundOnAir({ mode: 'group', view: 'c_performing', slot, sound: 'everyone' })), [true, true, true, true]);
  assert.deepEqual(['a', 'c'].map((slot) => soundOnAir({ mode: 'group', view: 'c_performing', slot, sound: 'performer' })), [false, true]);
  // Only the host, only during a performance.
  const taken = ['a', 'b', 'c'];
  assert.deepEqual(decideGroupSound({ by: 'a', view: 'c_performing', current: 'performer', want: 'everyone', taken }), { kind: 'set_sound', sound: 'everyone' });
  assert.deepEqual(decideGroupSound({ by: 'a', view: 'c_performing', current: 'everyone', want: 'performer', taken }), { kind: 'set_sound', sound: 'performer' });
  assert.deepEqual(decideGroupSound({ by: 'c', view: 'c_performing', want: 'everyone', taken }), { kind: 'refused', reason: 'host_only_sound' }, 'not the performer either');
  assert.deepEqual(decideGroupSound({ by: 'a', view: 'conversation', want: 'everyone', taken }), { kind: 'refused', reason: 'nobody_performing' });
  assert.deepEqual(decideGroupSound({ by: 'a', view: 'c_performing', current: null, want: 'performer', taken }), { kind: 'noop', reason: 'already_set' });
  // Never applied to a solo show or a Versus.
  assert.equal(soundOnAir({ mode: 'versus', view: 'a_performing', slot: 'b' }), true);
  assert.equal(soundOnAir({ mode: 'solo', view: 'conversation', slot: 'a' }), true);
  assert.equal(soundOnAir(), true);
});

test('the wiring: the recorder is told it is a group show, the page draws it, and the stage reaches the page at once', () => {
  assert.match(read('lib/pipeline/livekitEgress.js'), /layout: performanceMode === 'versus' \|\| performanceMode === 'group' \? performanceMode : 'solo'/);
  const page = read('components/ProgramFeedPage.jsx');
  assert.match(page, /asked === 'versus' \|\| asked === 'group' \? asked : 'solo'/);
  assert.match(page, /s\.el\.muted = !soundOnAir\(\{ mode: layout, view: state\.versusView \|\| 'conversation', slot: s\.slot, sound: state\.stageSound \}\)/);
  assert.match(page, /mode: layout,/);
  // A viewer who is handed the cameras directly sees the same layout.
  assert.match(read('lib/player/feedSession.js'), /s\.performance_mode === 'group' \? s\.performance_mode : 'solo'/);
  // Only the Versus corner is laid over a picture. A group show's thumbnails are below theirs.
  const stage = read('lib/player/programStage.js');
  assert.match(stage, /const isInset = \(role\) => role === 'corner';/);
  assert.ok(!/L\.role === 'corner'/.test(stage), 'every placement asks isInset');
  // The stage route writes the room's note itself, before the audit, only on a real change.
  const route = read('app/api/artist/shows/[id]/stage/route.js');
  assert.match(route, /const note = \(view, sound\) => pushRoomState\(show\.room_name, \{ program: show\.program \|\| null, versusView: view, showLook: show\.look \|\| null, stageSound: sound, now: true \}\);/);
  assert.match(route, /if \(r\.changed\) await note\(r\.view, 'performer'\);/);
});

test('the room\'s note carries the host\'s sound choice, and says nothing when it is the usual one', async () => {
  const { programNote, readProgramNote } = await import('../lib/program.js');
  const open = programNote({ cut: 'main' }, { versusView: 'c_performing', stageSound: 'everyone' });
  assert.equal(JSON.parse(open).stageSound, 'everyone');
  assert.equal(readProgramNote(open).stageSound, 'everyone');
  const usual = programNote({ cut: 'main' }, { versusView: 'c_performing', stageSound: 'performer' });
  assert.ok(!('stageSound' in JSON.parse(usual)), 'a solo show\'s note is unchanged');
  assert.equal(readProgramNote(usual).stageSound, 'performer');
  assert.equal(readProgramNote('not json').stageSound, 'performer', 'an unreadable note is the safe answer');
  assert.equal(readProgramNote(JSON.stringify({ stageSound: 'anything' })).stageSound, 'performer');
});

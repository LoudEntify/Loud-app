// Korey's third device test, 2 Dec, 10:12. The points that were faults
// in what was already built: Discover not showing a new show's cover
// (1), the keyboard covering typing boxes (8), and no way for a viewer
// to put the comments away (10).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dueForReload, sameFeed, placeAfterReload, cardKey, FRESH_EVERY_MS, FRESH_MIN_GAP_MS } from '../lib/freshList.js';
import { keyboardCover, bottomAboveKeyboard } from '../lib/keyboardSpace.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

const show = (id, extra = {}) => ({ kind: 'soon', show: { id, title: id, derived_state: 'waiting', cover_url: null, ...extra } });

test('a list on screen asks again, and never twice in a row', () => {
  assert.equal(dueForReload({ lastAskedAt: 0, now: 1_000_000 }), true, 'the first time');
  assert.equal(dueForReload({ lastAskedAt: 1_000_000, now: 1_000_000 + FRESH_MIN_GAP_MS - 1 }), false);
  assert.equal(dueForReload({ lastAskedAt: 1_000_000, now: 1_000_000 + FRESH_MIN_GAP_MS }), true);
  assert.ok(FRESH_EVERY_MS <= 30_000, 'a show booked now is on Discover within half a minute');
});

test('a feed that has not changed leaves the screen alone; one that has does not', () => {
  const a = [show('one'), show('two')];
  assert.equal(sameFeed(a, [show('one'), show('two')]), true);
  // The morning of 2 Dec: a show booked with a video cover.
  assert.equal(sameFeed(a, [show('one'), show('two'), show('week1', { cover_url: 'https://x/c.mp4' })]), false, 'a new show');
  assert.equal(sameFeed(a, [show('one'), show('two', { cover_url: 'https://x/c.jpg' })]), false, 'a cover added');
  assert.equal(sameFeed(a, [show('one'), { kind: 'live', show: { ...show('two').show, derived_state: 'live' } }]), false, 'a show going live');
  assert.equal(sameFeed(a, [show('two'), show('one')]), false, 'a new order');
  assert.equal(sameFeed(null, []), false, 'nothing loaded yet is not the same as an empty feed');
});

test('the card being watched stays the card being watched', () => {
  const before = [show('one'), show('two'), show('three')];
  // A new show arrives at the front: 'two' moves from 1 to 2.
  assert.equal(placeAfterReload(before, [show('new'), ...before], 1), 2);
  // The watched card has gone: stay in the same place, inside the list.
  assert.equal(placeAfterReload(before, [show('one')], 2), 0);
  assert.equal(placeAfterReload(before, [], 1), 0);
  assert.equal(placeAfterReload(null, before, 0), 0);
  assert.equal(cardKey({ recording: { id: 'r1' } }), 'recording:r1');
  assert.notEqual(cardKey(show('x')), cardKey({ recording: { id: 'x' } }), 'a show and a recording never share a key');
});

test('how much of the screen the keyboard covers', () => {
  // A phone 844 tall, drawn edge to edge, keyboard top at 508.
  assert.equal(keyboardCover(844, 508), 336);
  // A phone that still shrinks the window: the screen ends where the keyboard starts.
  assert.equal(keyboardCover(508, 508), 0);
  // A sheet that ends above the keyboard is not covered.
  assert.equal(keyboardCover(400, 508), 0);
  // Keyboard away, or a reading that is not a number.
  assert.equal(keyboardCover(844, null), 0);
  assert.equal(keyboardCover(844, 0), 0);
  assert.equal(keyboardCover(undefined, 508), 0);
});

test('the console chat box rides just above the keyboard and rests where it was', () => {
  assert.equal(bottomAboveKeyboard(216, 0), 216, 'no keyboard: where the board puts it');
  assert.equal(bottomAboveKeyboard(216, 336), 344, 'keyboard up: clear of it by a small gap');
  assert.equal(bottomAboveKeyboard(216, 120), 216, 'a short keyboard it already clears does not move it');
});

test('the screens use them', () => {
  const discover = read('native/app/(tabs)/discover.js');
  assert.match(discover, /useFreshOnFocus\(load/);
  assert.match(discover, /active=\{index === active && focused\}/, 'a card plays only while Discover is in front');
  assert.match(discover, /onPicture=\{setPicture\}/);
  assert.match(discover, /!\(live && active && picture\) && show\?\.cover_url/, 'the cover stays until a live show has a picture');
  assert.doesNotMatch(discover, /thirty minutes ahead/, 'the empty state no longer promises a rule staging does not have');
  assert.match(read('native/app/(tabs)/live.js'), /useFreshOnFocus\(load/);

  const surface = read('native/src/ui/Surface.js');
  assert.equal((surface.match(/useKeyboardCover\(\)/g) || []).length, 2, 'Screen and Sheet both make room');
  const consoleScreen = read('native/app/artist/console/[id].js');
  assert.match(consoleScreen, /bottomAboveKeyboard\(216, kb\.cover\)/);

  const showScreen = read('native/app/show/[id].js');
  assert.match(showScreen, /paddingBottom: kb\.cover/);
  assert.match(showScreen, /testID="show-chat-toggle"/);
  assert.match(showScreen, /chatHidden \? \[\] : bubblesFor\(comments\)/);
  const web = read('components/viewer/ShowScreen.jsx');
  assert.match(web, /data-testid="comments-toggle"/, 'the website has it too');
  assert.match(web, /chatHidden \? 'Show comments' : 'Hide comments'/);

  // What the phone saw is written down for next time.
  assert.match(read('native/src/ShowCover.js'), /report\('cover_video'/);
  assert.match(consoleScreen, /report\('keyboard'/);
  assert.match(read('native/src/report.js'), /\/api\/events/);
});

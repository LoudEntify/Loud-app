// Korey, 1 Dec, 21:09: "if for any reason I close the app I should be
// able to join the show back by going to my profile. Only when I close
// the show by using the End show button should it close permanently."
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isShowRunning, runningShowOf, performerGate } from '../lib/showWindow.js';
import { isOverForCameras, effectiveState } from '../lib/showState.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const NOW = Date.parse('2026-12-01T21:09:00Z');
const ago = (min) => new Date(NOW - min * 60000).toISOString();

// The show from that evening, as staging held it: booked for 19:53,
// started 19:54, never ended. With a booked length of thirty minutes
// its window had been shut for half an hour by 21:09.
const SAHAA = { id: 'sahaa', title: 'Sahaa', slated_at: '2026-12-01T19:53:00Z', duration_minutes: 30, state: 'live', actual_started_at: '2026-12-01T19:54:34Z', actual_ended_at: null, cancelled_at: null };

test('a show is on from Go live until End show, and the clock does not come into it', () => {
  assert.equal(isShowRunning(SAHAA), true);
  assert.equal(isShowRunning({ ...SAHAA, actual_started_at: null, state: 'scheduled' }), false, 'booked is not on');
  assert.equal(isShowRunning({ ...SAHAA, actual_ended_at: ago(1), state: 'ended' }), false, 'End show ends it');
  assert.equal(isShowRunning({ ...SAHAA, state: 'ended' }), false);
  assert.equal(isShowRunning({ ...SAHAA, cancelled_at: ago(1) }), false);
  assert.equal(isShowRunning(null), false);
  // A week later it is still on, because nobody ended it.
  assert.equal(isShowRunning({ ...SAHAA, slated_at: ago(7 * 24 * 60), actual_started_at: ago(7 * 24 * 60) }), true);
});

test('the artist is let back in after the booked length has passed', () => {
  // What the route said to him before: the window has closed.
  const before = performerGate({ ...SAHAA, actual_started_at: null, state: 'soundcheck' }, NOW);
  assert.deepEqual(before, { open: false, reason: 'This show\'s window has closed.' });
  // Now: it is on, so the door is open.
  assert.deepEqual(performerGate(SAHAA, NOW), { open: true });
  assert.deepEqual(performerGate(SAHAA, NOW + 24 * 3600_000), { open: true }, 'and tomorrow, if it is still on');
});

test('End show closes it for good', () => {
  const ended = { ...SAHAA, state: 'ended', actual_ended_at: ago(5) };
  assert.deepEqual(performerGate(ended, NOW), { open: false, reason: 'This show has ended.' });
  assert.equal(runningShowOf([ended]), null);
});

test('the rules for a show that has not started are the ones they were', () => {
  const booked = (slated) => ({ slated_at: slated, duration_minutes: 60, state: 'scheduled', actual_started_at: null, actual_ended_at: null });
  assert.equal(performerGate(booked(new Date(NOW + 10 * 60000).toISOString()), NOW).open, true, 'inside the half hour before');
  const early = performerGate(booked(new Date(NOW + 90 * 60000).toISOString()), NOW);
  assert.equal(early.open, false);
  assert.match(early.reason, /Too early/);
  assert.equal(performerGate(booked(ago(600)), NOW).open, false, 'a show nobody started still expires');
  assert.equal(performerGate({ slated_at: 'nonsense' }, NOW).open, false);
});

test('the profile offers the show that is on, and only that', () => {
  const shows = [
    { id: 'next', slated_at: new Date(NOW + 86400000).toISOString(), state: 'scheduled', actual_started_at: null, actual_ended_at: null, cancelled_at: null },
    SAHAA,
    { id: 'old', slated_at: ago(9000), state: 'ended', actual_started_at: ago(8999), actual_ended_at: ago(8900), cancelled_at: null },
  ];
  assert.equal(runningShowOf(shows)?.id, 'sahaa');
  assert.equal(runningShowOf(shows.filter((s) => s.id !== 'sahaa')), null);
  assert.equal(runningShowOf(null), null);
  assert.equal(runningShowOf([]), null);
  // Two left on (it should not happen, and it did in testing): the newest.
  const two = [SAHAA, { ...SAHAA, id: 'later', actual_started_at: '2026-12-01T20:30:00Z' }];
  assert.equal(runningShowOf(two).id, 'later');
  assert.equal(two[0].id, 'sahaa', 'and the list it was given is not reordered');
});

test('extra cameras stay on a show that runs over, and still leave one nobody started', () => {
  // The old rule on its own: the window has closed, so it is over.
  assert.equal(effectiveState(SAHAA, NOW), 'ended');
  // The rule cameras are asked now.
  assert.equal(isOverForCameras(SAHAA, NOW), false);
  assert.equal(isOverForCameras({ ...SAHAA, state: 'ended', actual_ended_at: ago(1) }, NOW), true, 'End show takes them off');
  // The pilot's five-hour camera: a show armed and never started, never ended.
  assert.equal(isOverForCameras({ slated_at: ago(400), duration_minutes: 60, state: 'soundcheck' }, NOW), true);
  assert.equal(isOverForCameras(null, NOW), false, 'no row is not a reason to take a camera off');
});

test('the routes and the profile use these rules', () => {
  const join = read('app/api/performer/join-show/route.js');
  assert.match(join, /performerGate\(show\)/);
  assert.doesNotMatch(join, /window has closed/, 'the route holds no second copy of the rule');
  const session = read('app/api/camfeed/session/route.js');
  assert.match(session, /isOverForCameras\(show\)/);
  assert.match(session, /actual_started_at, actual_ended_at, cancelled_at/, 'it reads the columns the rule needs');
  const profile = read('native/app/(tabs)/profile.js');
  assert.match(profile, /runningShowOf\(shows\)/);
  assert.match(profile, /testID="back-to-show"/);
  assert.match(profile, /actual_started_at, actual_ended_at, cancelled_at/, 'the profile reads the columns the rule needs');
});

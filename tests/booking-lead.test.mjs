// While we are building, a show on the staging site can start straight
// away (Korey, 1 Dec). Everywhere else the 30 minutes stand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MIN_LEAD_MS, NOW_GRACE_MS, bookingLeadMs, leadLine, earliestStart, validateBooking } from '../lib/schedule.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const MIN = 60_000;
const now = Date.parse('2026-12-01T18:24:30Z');
const at = (ms) => ({ mode: 'solo', startAt: new Date(ms).toISOString(), minutes: 45, title: 'Set' });

test('production keeps the 30 minutes, whatever else is true', () => {
  assert.equal(bookingLeadMs({ vercelEnv: 'production' }), MIN_LEAD_MS);
  assert.equal(bookingLeadMs({ vercelEnv: 'production', host: 'something.vercel.app' }), MIN_LEAD_MS);
  assert.equal(bookingLeadMs({ host: 'loudentify.app' }), MIN_LEAD_MS);
  assert.equal(bookingLeadMs({ host: 'www.loudentify.app' }), MIN_LEAD_MS);
});

test('anything that does not say what it is keeps the 30 minutes too', () => {
  assert.equal(bookingLeadMs(), MIN_LEAD_MS);
  assert.equal(bookingLeadMs({ vercelEnv: 'development' }), MIN_LEAD_MS);
  assert.equal(bookingLeadMs({ vercelEnv: undefined, host: 'localhost' }), MIN_LEAD_MS, 'the local stack and CI are as they were');
  assert.equal(bookingLeadMs({ host: 'vercel.app.evil.example' }), MIN_LEAD_MS);
  assert.equal(bookingLeadMs({ host: null }), MIN_LEAD_MS);
});

test('the staging site has no wait', () => {
  assert.equal(bookingLeadMs({ vercelEnv: 'preview' }), 0, 'the server knows from VERCEL_ENV');
  assert.equal(bookingLeadMs({ host: 'loud-app-git-staging-korey-alashe.vercel.app' }), 0, 'the app and the website know from the address');
  assert.equal(bookingLeadMs({ host: ' Loud-App-Git-Staging-Korey-Alashe.VERCEL.APP ' }), 0);
});

test('the override works both ways and ignores nonsense', () => {
  assert.equal(bookingLeadMs({ vercelEnv: 'preview', override: '30' }), 30 * MIN, 'rehearse the real rule on staging');
  assert.equal(bookingLeadMs({ vercelEnv: 'preview', override: '5' }), 5 * MIN);
  assert.equal(bookingLeadMs({ override: 0 }), 0);
  assert.equal(bookingLeadMs({ vercelEnv: 'preview', override: '' }), 0);
  assert.equal(bookingLeadMs({ vercelEnv: 'production', override: 'soon' }), MIN_LEAD_MS);
  assert.equal(bookingLeadMs({ vercelEnv: 'production', override: '-5' }), MIN_LEAD_MS);
  assert.equal(bookingLeadMs({ override: '99999' }), 24 * 60 * MIN);
});

test('with no wait a show can be booked for now, and for a moment ago, but not for the past', () => {
  const opts = { nowMs: now, leadMs: 0 };
  assert.equal(validateBooking(at(now + 2 * MIN), opts).ok, true);
  assert.equal(validateBooking(at(now), opts).ok, true);
  assert.equal(validateBooking(at(now - 3 * MIN), opts).ok, true, 'the form was filled in over a few minutes');
  const past = validateBooking(at(now - NOW_GRACE_MS - MIN), opts);
  assert.equal(past.ok, false);
  assert.equal(past.errors.startAt, 'That time has passed. Choose a time from now on.');
  // Everything else about a booking is checked as before.
  assert.ok(validateBooking({ ...at(now + MIN), title: '' }, opts).errors.title);
  assert.ok(validateBooking(at(now + 91 * 86400_000), opts).errors.startAt);
});

test('with the wait, nothing has changed', () => {
  assert.equal(validateBooking(at(now + 31 * MIN), { nowMs: now }).ok, true);
  assert.equal(validateBooking(at(now + 29 * MIN), { nowMs: now }).errors.startAt, 'The earliest start is 30 minutes from now.');
  assert.equal(validateBooking(at(now + 29 * MIN), { nowMs: now, leadMs: MIN_LEAD_MS }).errors.startAt, 'The earliest start is 30 minutes from now.');
  assert.equal(validateBooking(at(now + 4 * MIN), { nowMs: now, leadMs: 5 * MIN }).errors.startAt, 'The earliest start is 5 minutes from now.');
});

test('the first time the form offers', () => {
  const soon = earliestStart(now, 0);
  assert.ok(soon - now >= MIN && soon - now <= 2 * MIN, 'a minute or two from now');
  assert.equal(soon % MIN, 0, 'on a whole minute');
  assert.equal(validateBooking(at(soon), { nowMs: now, leadMs: 0 }).ok, true);
  const later = earliestStart(now);
  assert.ok(later - now >= 30 * MIN && later % (5 * MIN) === 0, 'unchanged with the wait');
});

test('the hint says which rule is in force', () => {
  assert.equal(leadLine(), 'The earliest start is 30 minutes from now.');
  assert.equal(leadLine(0), 'While we are testing, a show can start straight away.');
});

test('the server decides, from what it is; the screens follow from their address', () => {
  assert.match(read('app/api/artist/shows/route.js'), /validateBooking\(body, \{ leadMs: bookingLeadMs\(\{ vercelEnv: process\.env\.VERCEL_ENV, override: process\.env\.LOUD_BOOKING_LEAD_MINUTES \}\) \}\)/);
  const phone = read('native/app/artist/schedule.js');
  assert.match(phone, /bookingLeadMs\(\{ host: API_HOST \}\)/);
  assert.match(phone, /validateBooking\(\{ \.\.\.form, invitees, startAt \}, \{ leadMs \}\)/);
  assert.match(phone, /leadLine\(leadMs\)/);
  const web = read('components/artist/ScheduleScreen.jsx');
  assert.match(web, /bookingLeadMs\(\{ host: window\.location\.hostname \}\)/);
  assert.match(web, /leadLine\(leadMs\)/);
  // A show booked for now can go live now: its window opens 30 minutes before the slot.
  assert.match(read('lib/showWindow.js'), /WINDOW_OPENS_BEFORE_MS = 30 \* 60 \* 1000/);
});

test('the app reads the server\'s name from its address', () => {
  const cfg = read('native/src/config.js');
  const m = cfg.match(/export const API_HOST = String\(API_BASE\)(.+);/);
  assert.ok(m);
  const hostOf = (API_BASE) => eval(`String(API_BASE)${m[1]}`); // eslint-disable-line no-eval
  assert.equal(hostOf('https://loud-app-git-staging-korey-alashe.vercel.app'), 'loud-app-git-staging-korey-alashe.vercel.app');
  assert.equal(hostOf('https://loudentify.app/'), 'loudentify.app');
  assert.equal(hostOf('http://localhost:3000'), 'localhost');
  assert.equal(bookingLeadMs({ host: hostOf('https://loud-app-git-staging-korey-alashe.vercel.app') }), 0);
  assert.equal(bookingLeadMs({ host: hostOf('https://loudentify.app') }), MIN_LEAD_MS);
});

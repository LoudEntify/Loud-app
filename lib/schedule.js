// lib/schedule.js — booking rules, pure and shared by the form and the route.
// docs/CLAUDE.md §5: "Shows are booked at least 30 minutes ahead. No
// unscheduled go-live." PRD 115: lengths from 10 minutes to over an hour.
import { normaliseOrientation } from './orientation.js';
import { cleanInvitees } from './pipeline/groupShow.js';

export const MIN_LEAD_MS = 30 * 60_000;
export const LENGTH_OPTIONS = [15, 30, 45, 60, 90];
export const MIN_MINUTES = 15;   // the existing shows_duration_sane check (15–180)
export const MAX_MINUTES = 180;
export const SLOTS_PER_MONTH = 12;

// ── WHILE WE ARE BUILDING: NO WAIT ON STAGING ───────────────────
// Korey, 1 Dec: "Can we ensure that the 30 minute start for scheduling
// a show is taken away till we conclude all build. So that allows us
// test quickly."
//
// The rule itself is not removed. It is 30 minutes wherever real
// artists book (production, and anything that does not say what it
// is), and nothing on the staging site, which is where the test builds
// of the app point. So there is nothing to remember to put back: a
// build promoted to production has the 30 minutes because production
// is production.
//
//   the server    knows from VERCEL_ENV: 'preview' is the staging site
//   the app       knows from the address of the server it talks to
//   the website   knows from its own address
//
// The server is the one that decides. The app and the website only use
// this to show the right hint and the right first time; if they were
// ever wrong the server would refuse in its own words.
//
// LOUD_BOOKING_LEAD_MINUTES on the server overrides both ways: 30 to
// rehearse the real rule on staging, 0 never to be set on production.
/** A start this far in the past is still "now": the form is filled in over a minute or two. */
export const NOW_GRACE_MS = 10 * 60_000;

export function bookingLeadMs({ vercelEnv = null, host = null, override = null } = {}) {
  if (override !== null && override !== undefined && String(override).trim() !== '') {
    const m = Number(override);
    if (Number.isFinite(m) && m >= 0) return Math.min(m, 24 * 60) * 60_000;
  }
  if (vercelEnv === 'production') return MIN_LEAD_MS;
  if (vercelEnv === 'preview') return 0;
  if (typeof host === 'string' && /\.vercel\.app$/i.test(host.trim())) return 0;
  return MIN_LEAD_MS;
}

/** The line under the date and time on the booking form. */
export const leadLine = (leadMs = MIN_LEAD_MS) => (leadMs > 0
  ? `The earliest start is ${Math.round(leadMs / 60_000)} minutes from now.`
  : 'While we are testing, a show can start straight away.');

export function earliestStart(nowMs = Date.now(), leadMs = MIN_LEAD_MS) {
  // No wait: the next whole minute but one, so there is always a moment to press Book.
  if (!(leadMs > 0)) return (Math.floor(nowMs / 60_000) + 2) * 60_000;
  const t = nowMs + leadMs;
  return Math.ceil(t / 300_000) * 300_000; // next 5-minute mark
}

export function validateBooking(input, { nowMs = Date.now(), leadMs = MIN_LEAD_MS } = {}) {
  const errors = {};
  // Portrait or landscape: the artist's choice at booking, because it decides
  // the shape of everything downstream (lib/orientation.js).
  const orientation = normaliseOrientation(input.orientation);
  // 'group' is three to ten artists (docs/GROUP_SHOW.md). Whether group
  // shows are being offered at all is the route's question, not this one's.
  const mode = ['solo', 'versus', 'group'].includes(input.mode) ? input.mode : null;
  if (!mode) errors.mode = 'Solo, Versus or Group.';
  const start = Date.parse(input.startAt || '');
  if (!Number.isFinite(start)) errors.startAt = 'Choose a date and time.';
  else if (leadMs > 0 && start - nowMs < leadMs) errors.startAt = leadLine(leadMs);
  else if (!(leadMs > 0) && start - nowMs < -NOW_GRACE_MS) errors.startAt = 'That time has passed. Choose a time from now on.';
  else if (start - nowMs > 90 * 86400_000) errors.startAt = 'Shows can be booked up to 90 days ahead.';
  const minutes = Number(input.minutes);
  if (!Number.isInteger(minutes) || minutes < MIN_MINUTES || minutes > MAX_MINUTES) errors.minutes = `Between ${MIN_MINUTES} minutes and 3 hours.`;
  const title = String(input.title || '').trim();
  if (!title) errors.title = 'Give your show a name.';
  if (title.length > 80) errors.title = 'Keep the title under 80 characters.';
  const genre = String(input.genre || '').trim() || null;
  if (mode === 'versus' && !input.inviteeId && !input.inviteeUsername) errors.invitee = 'Pick the artist to invite.';
  let invitees = null;
  if (mode === 'group') {
    const c = cleanInvitees(input.invitees);
    if (c.ok) invitees = c.names; else errors.invitees = c.error;
  }
  const ok = Object.keys(errors).length === 0;
  return { ok, errors, values: ok ? { mode, startAt: new Date(start).toISOString(), minutes, title, genre, description: String(input.description || '').trim().slice(0, 500) || null, orientation, placeId: input.placeId || null, inviteeId: input.inviteeId || null, inviteeUsername: input.inviteeUsername || null, coverUrl: input.coverUrl || null, invitees } : null };
}

/** The reminders still in the future for a show (24h, 4h, 1h, 30m). */
export function reminderOffsetsDue(startAtMs, nowMs = Date.now()) {
  return [1440, 240, 60, 30].filter((m) => startAtMs - m * 60_000 > nowMs);
}

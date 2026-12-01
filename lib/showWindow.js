// lib/showWindow.js
// ─────────────────────────────────────────────────────────────
// The show-window rule, as pure functions over a `show` row and a clock.
//
// DELIBERATELY NOT a client module and with NO imports, because BOTH
// sides need it: the browser (Discover, Kit Check, the live page, the
// schedule list) and the server (app/api/performer/join-show, which
// gates the token). Those two disagreeing about when a show is over is
// the kind of bug where an artist is told their window is shut by a
// screen and let in by a route, or the reverse.
//
// It used to be exactly that: lib/scheduling.js had one three-hour
// constant and join-show had its own copy of the same three hours. Two
// copies of a number that was itself a placeholder for the duration
// nobody had asked for.
// ─────────────────────────────────────────────────────────────

// How early the BROADCAST window opens, for setup and soundcheck. The
// show window itself opens at the slated time; these two differ only at
// the start and close together.
export const WINDOW_OPENS_BEFORE_MS = 30 * 60 * 1000;

// ── PRODUCT RULING 1: EVERY SHOW HAS A DURATION ───────────────
//
// A show used to have a start and no end, so everything downstream
// invented one — a flat three-hour window, an unbounded "Live Now", a
// GO LIVE that would arm on a show slated last Tuesday, and an Upcoming
// list that could never tell "hasn't happened yet" from "never
// happened". All four were guessing at the same missing fact.
//
// THE ONE DEFINITION, applied everywhere:
//
//     show window = slated_at  →  slated_at + duration + 15 min grace
//
// The grace exists because a show that runs three minutes long is a show
// running slightly long, not a show that has broken a rule. Fifteen
// minutes is enough for an encore and short enough that an abandoned
// room does not sit open for an afternoon.
export const DEFAULT_DURATION_MINUTES = 60;
export const DURATION_OPTIONS_MINUTES = [30, 60, 90, 120, 180];
export const MIN_DURATION_MINUTES = 15;
export const MAX_DURATION_MINUTES = 180;
export const WINDOW_GRACE_MS = 15 * 60 * 1000;

/**
 * This show's duration in ms.
 *
 * Falls back to the default when `duration_minutes` is absent, which is
 * the PRE-MIGRATION state: the column arrives with
 * docs/overnight2_12_shows_duration.sql, and until it does every show
 * behaves as a 60-minute show rather than the rules switching off. The
 * clamp is not paranoia — the DB constraint is NOT VALID, so a
 * hand-edited legacy row could hold anything.
 */
export function showDurationMs(show) {
  const raw = Number(show?.duration_minutes);
  const minutes = Number.isFinite(raw) && raw > 0
    ? Math.min(Math.max(raw, MIN_DURATION_MINUTES), MAX_DURATION_MINUTES)
    : DEFAULT_DURATION_MINUTES;
  return minutes * 60 * 1000;
}

/** The show itself starts at its slated time. Named for symmetry. */
export function showWindowOpensAt(show) {
  if (!show?.slated_at) return null;
  return new Date(show.slated_at).getTime();
}

/**
 * When the show window shuts. THE authority for: is this still live, can
 * it still be armed, does it belong in Live Now, is it expired.
 *
 * `ends_at` still wins when set — it is the explicit override for a show
 * with an unusual end, and duration is the default path.
 */
export function showWindowClosesAt(show) {
  if (!show?.slated_at) return null;
  if (show.ends_at) return new Date(show.ends_at).getTime();
  return new Date(show.slated_at).getTime() + showDurationMs(show) + WINDOW_GRACE_MS;
}

/** Is the show itself in progress right now (ignoring soundcheck)? */
export function isShowWindowOpen(show, now = Date.now()) {
  const opens = showWindowOpensAt(show);
  const closes = showWindowClosesAt(show);
  if (opens === null) return false;
  return now >= opens && now < closes;
}

/**
 * Scheduled, never run, and its window has now closed.
 *
 * This is what Upcoming needs to stop showing something as pending
 * forever. Deliberately excludes 'ended' (that show happened and
 * finished) — an expired show is one nobody ever started.
 */
export function isExpired(show, now = Date.now()) {
  if (!show || show.state === 'ended') return false;
  const closes = showWindowClosesAt(show);
  return closes !== null && now >= closes;
}

/** How much of the show is left, in ms. Negative once past the end. */
export function msRemainingInShow(show, now = Date.now()) {
  if (!show?.slated_at) return null;
  return (new Date(show.slated_at).getTime() + showDurationMs(show)) - now;
}


/**
 * Is this show ON: started, and not ended by anyone?
 *
 * Korey, 1 Dec: "if for any reason I close the app I should be able to
 * join the show back by going to my profile. Only when I close the show
 * by using the End show button should it close permanently."
 *
 * So a running show is not governed by its booked window. The window
 * decides when a show may START. Once it has started, the only thing
 * that ends it is End show (or the account being closed, or a safety
 * stop), and until then its artist can always get back in: a phone
 * that died, an app that was swiped away, a show that ran over.
 */
export function isShowRunning(show) {
  return Boolean(show && show.actual_started_at && !show.actual_ended_at && !show.cancelled_at && show.state !== 'ended');
}

/**
 * The running show to offer an artist the way back into, from their own
 * list of shows: the one most recently started. Null when none is on.
 */
export function runningShowOf(shows) {
  const on = (Array.isArray(shows) ? shows : []).filter(isShowRunning);
  if (!on.length) return null;
  return on.sort((a, b) => Date.parse(b.actual_started_at) - Date.parse(a.actual_started_at))[0];
}

export function windowOpensAt(show) {
  if (!show?.slated_at) return null;
  return new Date(show.slated_at).getTime() - WINDOW_OPENS_BEFORE_MS;
}

/**
 * When the BROADCAST window shuts — when LiveKit may no longer be
 * touched for this show.
 *
 * Tied to the show's own window rather than a flat three hours. That
 * flat number was the placeholder standing in for a duration nobody had
 * asked for: a 30-minute set held its connection window open for two and
 * a half hours after it finished.
 */
export function windowClosesAt(show) {
  return showWindowClosesAt(show);
}

/**
 * Is this show's broadcast window open right now? This is the ONLY
 * question that should gate a LiveKit connection.
 */
export function isWindowOpen(show, now = Date.now()) {
  if (!show || show.state === 'ended') return false;
  const opens = windowOpensAt(show);
  const closes = windowClosesAt(show);
  if (opens === null) return false;
  return now >= opens && now < closes;
}

// ── THE KIT CHECK HANDOVER (Finding 1) ────────────────────────
// How long before showtime the countdown overlay appears.
export const HANDOVER_COUNTDOWN_SECONDS = 60;

/**
 * What Kit Check should be doing right now.
 *
 * Pulled out of components/KitCheck.jsx as a pure function so it can be
 * tested without a browser, a session or a database — which is exactly
 * what was missing when the countdown broke twice in a row:
 *
 *   round 1: it counted down from the WINDOW OPENING (T−30) instead of
 *            from showtime, throwing the artist on stage minutes early.
 *   round 2: it stopped firing entirely — `nextUpcomingShow` threw
 *            (the re-export/scope bug), and because Kit Check calls it
 *            inside an ASYNC EFFECT rather than during render, the throw
 *            became an unhandled rejection instead of a crash. `upcoming`
 *            stayed null and the whole condition was silently false.
 *
 * Both were one predicate nobody could exercise in isolation. Now it is
 * one function with a name, and scripts/window-tests.mjs runs it.
 *
 * Returns:
 *   'none'      no show, or its broadcast window is not open
 *   'waiting'   window open, more than the countdown away
 *   'countdown' inside the final minute — show the overlay
 *   'due'       showtime reached — hand over to the stage
 */
export function handoverState(show, now = Date.now(), countdownSeconds = HANDOVER_COUNTDOWN_SECONDS) {
  const base = { status: 'none', secondsToShowtime: null, countdown: null };
  if (!show?.id || !show?.slated_at) return base;
  if (!isWindowOpen(show, now)) return base;

  const slated = new Date(show.slated_at).getTime();
  if (Number.isNaN(slated)) return base;

  // Ceil, so 59.4s reads as 60 rather than 59 and the overlay does not
  // appear to skip a number on its first tick.
  const secondsToShowtime = Math.ceil((slated - now) / 1000);

  if (secondsToShowtime > countdownSeconds) {
    return { status: 'waiting', secondsToShowtime, countdown: null };
  }
  if (secondsToShowtime > 0) {
    return { status: 'countdown', secondsToShowtime, countdown: secondsToShowtime };
  }
  // Clamped at zero: opening Kit Check AFTER showtime (window still
  // open) must read 0 and hand over immediately, never a negative number.
  return { status: 'due', secondsToShowtime, countdown: 0 };
}

/**
 * Can the artist take themselves to the stage by hand right now?
 *
 * The BROADCAST window (T−30 → close), deliberately — not the show
 * window. Stated because it is a choice: the manual button is "take me
 * to my show now", and the same T−30 that lets an artist set up and
 * soundcheck is when going to the stage becomes a reasonable thing to
 * want. It matches canGoLive's own lower bound (lib/showState.js), so
 * the console's GO LIVE and Kit Check's cannot disagree about when
 * either is available.
 */
export function canHandOverNow(show, now = Date.now()) {
  return isWindowOpen(show, now);
}


// ── COUNTDOWN COPY ────────────────────────────────────────────
/** "in 2h 14m" / "in 3 days" / "now" — for dashboard copy. */
export function humanCountdown(ms) {
  if (ms === null) return '';
  if (ms <= 0) return 'now';
  // Seconds under a minute. Without this the last 59 seconds before a
  // window opens all read "in 0m" -- on the Go Live button, which is
  // exactly the minute an artist is standing there watching it, and on
  // the viewer's countdown to showtime.
  const secs = Math.floor(ms / 1000);
  if (secs < 60) return `in ${secs}s`;
  const mins = Math.floor(ms / 60000);
  if (mins < 60) return `in ${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `in ${hours}h ${mins % 60}m`;
  const days = Math.floor(hours / 24);
  return `in ${days} day${days === 1 ? '' : 's'}`;
}

// ── COUNTDOWN TO SHOWTIME ─────────────────────────────────────
// Structured parts rather than a formatted string, so the homepage can
// render days/hours/minutes/seconds as separate elements and the caller
// decides the typography.
//
// `scale` is the largest unit that currently matters, which is what
// makes the countdown change character as it approaches: days a week
// out, then hours, then minutes, then a second-by-second clock in the
// last minute. A single MM:SS format cannot do that -- it reads
// "4320:00" three days out, which is not a countdown, it is a number.
//
// Pure and in this module for the same reason humanCountdown is: it has
// to be runnable without a browser or a Supabase client.
export function countdownParts(ms) {
  const done = !Number.isFinite(ms) || ms <= 0;
  const total = done ? 0 : Math.floor(ms / 1000);
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  let scale = 'seconds';
  if (days > 0) scale = 'days';
  else if (hours > 0) scale = 'hours';
  else if (minutes > 0) scale = 'minutes';
  return { total, days, hours, minutes, seconds, scale, done };
}

/**
 * May a performer be let into this show's room right now?
 * { open: true } or { open: false, reason } with a sentence for them.
 *
 * This was a private function of app/api/performer/join-show. It lives
 * here so the rule can be tested without a server.
 */
export function performerGate(show, now = Date.now()) {
  const slated = new Date(show.slated_at).getTime();
  if (Number.isNaN(slated)) return { open: false, reason: 'This show has no valid start time.' };
  if (show.state === 'ended') return { open: false, reason: 'This show has ended.' };
  // A show that is on stays open to the people in it, whatever the
  // clock says. The window decides when a show may start; only End show
  // ends it (isShowRunning above). Without this an artist
  // whose app closed, or whose show ran past its booked length, was
  // told "This show's window has closed" and could not get back to a
  // show that was still live.
  if (isShowRunning(show)) return { open: true };
  const opens = slated - WINDOW_OPENS_BEFORE_MS;
  const closes = showWindowClosesAt(show);
  if (now < opens) {
    const mins = Math.ceil((opens - now) / 60000);
    return { open: false, reason: `Too early — your window opens in ${mins} minute${mins === 1 ? '' : 's'}.` };
  }
  if (now >= closes) return { open: false, reason: 'This show\'s window has closed.' };
  return { open: true };
}

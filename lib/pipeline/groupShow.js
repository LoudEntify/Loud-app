// lib/pipeline/groupShow.js — a show with three to ten artists. Pure.
//
// Korey, 7 Dec 2026, "for when we build it": up to ten artists, each in
// a different place, so they take turns. Talking is like a meeting: all
// of them in a matrix, big enough to be seen and all on one page.
// Performing is one main stage with the performer on it and the other
// artists as video thumbnails. One control for performing with a choice
// of who, and one for talking.
// Korey, 29 Dec: "Can we create the multi participant show path?"
//
// This file holds the three things that must be the same everywhere a
// group show is shown or run, so that the page that composes the show,
// the host's board, a guest's phone and the tests cannot disagree:
//
//   SEATS   a to j. The host is seat a. A seat is a row in show_slots.
//   STAGE   one fact per show (shows.versus_view): 'conversation', or
//           '<seat>_performing'. Who may change it is decided here.
//   LAYOUT  where each artist is drawn for a stage, in a frame of any
//           shape, for however many of them are sending a picture.
//
// It is its own kind of show ('group'), beside solo and Versus, and it
// does not alter either. A Versus keeps its own rules
// (lib/pipeline/stageRequests.js: either artist may ask for the stage
// and the one on it answers). Ten people asking each other does not
// work, so a group show has a host.

export const GROUP_MODE = 'group';
export const GROUP_SLOTS = Object.freeze(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j']);
/** The host and at least two guests: with one guest it is a Versus. */
export const GROUP_MIN = 3;
export const GROUP_MAX = GROUP_SLOTS.length;
export const HOST_SLOT = 'a';

export const isGroupShow = (show) => show?.performance_mode === GROUP_MODE;
export const isSeat = (slot) => GROUP_SLOTS.includes(slot);

/** The seats of a show of `n` artists, host first. */
export function seatsFor(n) {
  const k = Math.max(0, Math.min(GROUP_MAX, Math.floor(Number(n) || 0)));
  return GROUP_SLOTS.slice(0, k);
}

/** How many artists a group show may have, as a checked number, or null. */
export function groupSize(n) {
  const k = Number(n);
  return Number.isInteger(k) && k >= GROUP_MIN && k <= GROUP_MAX ? k : null;
}

// ── the stage ───────────────────────────────────────────────────
export const CONVERSATION = 'conversation';
export const stageViewFor = (slot) => `${slot}_performing`;
export const GROUP_VIEWS = Object.freeze([CONVERSATION, ...GROUP_SLOTS.map(stageViewFor)]);

/** The seat on stage, or null while everybody is talking. */
export function seatOnStage(view) {
  const m = /^([a-j])_performing$/.exec(String(view || ''));
  return m ? m[1] : null;
}

/**
 * What a tap on the stage control does.
 *
 *   action 'talk'                    everybody back in the grid
 *   action 'perform', target seat    that artist takes the main stage
 *
 * Who may:
 *   - The host (seat a) may do either, for any seat that is taken.
 *   - The artist on stage may end their own turn ('talk'). Nobody should
 *     be held on a stage they want to leave.
 *   - A guest may not put anybody on stage, themselves included. The
 *     host runs the order. (Asking for the stage is not built yet.)
 *
 * `taken` is the seats somebody holds: the host's, and each accepted
 * invite. An empty seat cannot perform.
 *
 * → { kind: 'set_view', view } | { kind: 'noop', reason } | { kind: 'refused', reason }
 */
export function decideGroupStage({ currentView = CONVERSATION, by, action, target = null, taken = [] } = {}) {
  if (!isSeat(by) || !taken.includes(by)) return { kind: 'refused', reason: 'not_in_show' };
  const onStage = seatOnStage(currentView);
  if (action === 'talk') {
    if (!onStage) return { kind: 'noop', reason: 'already_talking' };
    if (by !== HOST_SLOT && by !== onStage) return { kind: 'refused', reason: 'host_only' };
    return { kind: 'set_view', view: CONVERSATION };
  }
  if (action === 'perform') {
    if (by !== HOST_SLOT) return { kind: 'refused', reason: 'host_only' };
    const seat = target == null ? by : target;
    if (!isSeat(seat)) return { kind: 'refused', reason: 'no_such_seat' };
    if (!taken.includes(seat)) return { kind: 'refused', reason: 'seat_empty' };
    if (onStage === seat) return { kind: 'noop', reason: 'already_on_stage' };
    return { kind: 'set_view', view: stageViewFor(seat) };
  }
  return { kind: 'noop', reason: 'unknown_action' };
}

/** The sentence for a refusal, for the person who tapped. */
export function stageRefusal(reason) {
  return ({
    not_in_show: 'You are not in this show.',
    host_only: 'The host chooses who performs.',
    no_such_seat: 'There is no such seat in this show.',
    seat_empty: 'Nobody has taken that seat yet.',
    host_only_sound: 'Only the host can open everybody\'s sound.',
    nobody_performing: 'Everybody is already heard while you talk.',
  })[reason] || 'That could not be done.';
}

// ── the layout ──────────────────────────────────────────────────
// A thumbnail is this share of the frame's height (and the frame's own shape).
export const THUMB_HEIGHT_SHARE = 0.12;
/** The gap between thumbnails and the margin around the row, as shares of the frame's short side. */
export const THUMB_GAP_SHARE = 0.012;
export const THUMB_MARGIN_SHARE = 0.03;

/**
 * The grid for `n` artists in a frame w by h: { cols, rows }.
 *
 * Every artist's own picture has the frame's shape (a show is all
 * portrait or all landscape, 14 Oct). The grid chosen is the one in
 * which such a picture is shown largest without being cut: for each
 * possible number of columns, how big would a frame-shaped picture be
 * if it had to fit inside one cell? The largest wins. A tie goes to the
 * grid with fewer empty cells, then to the one that follows the frame
 * (more rows in a tall frame, more columns in a wide one).
 *
 * Tall frame: 1x2 for two, 2x2 for three and four, 2x3 for five and six,
 * 3x3 for seven to nine, 3x4 for ten. Wide frame: the same turned over.
 */
export function gridFor(n, w, h) {
  const count = Math.max(1, Math.min(GROUP_MAX, Math.floor(Number(n) || 1)));
  const tall = h >= w;
  let best = null;
  for (let cols = 1; cols <= count; cols += 1) {
    const rows = Math.ceil(count / cols);
    const fit = Math.min(1 / cols, 1 / rows);          // a frame-shaped picture inside one cell, as a share of the frame
    const empty = cols * rows - count;
    const natural = tall ? rows >= cols : cols >= rows;
    const better = !best
      || fit > best.fit + 1e-9
      || (Math.abs(fit - best.fit) <= 1e-9 && (empty < best.empty || (empty === best.empty && natural && !best.natural)));
    if (better) best = { cols, rows, fit, empty, natural };
  }
  return { cols: best.cols, rows: best.rows };
}

/**
 * Where everybody is drawn.
 *
 * @param view     the stage: 'conversation' or '<seat>_performing'
 * @param present  the seats sending a picture, in any order
 * @param w, h     the frame
 * @returns { view, layers: [{ slot, rect:{x,y,w,h}, role:'cell'|'full'|'thumb', label:true }], grid?, degraded? }
 *
 * DEGRADE, NEVER STOP. The show must never stop for one artist's
 * connection:
 *   - the artist on stage is not sending: everybody who is goes back to
 *     the grid, and the layout says so (degraded: 'performer_absent');
 *   - one artist alone is sending: they fill the frame;
 *   - nobody is sending: no layers, and the page draws its own holding
 *     picture.
 * The stage itself (shows.versus_view) is not changed by any of this:
 * when the performer's picture comes back, so does the stage.
 */
export function groupLayout({ view = CONVERSATION, present = [], w, h } = {}) {
  const seats = GROUP_SLOTS.filter((s) => present.includes(s));        // seat order, whatever order they arrived in
  // One picture with the frame to itself. Drawn whole, with bars: a
  // camera held the other way to the show is never cut to fit it.
  const whole = (slot) => ({ slot, rect: { x: 0, y: 0, w, h }, role: 'stage', label: true });
  if (!seats.length) return { view: CONVERSATION, layers: [], degraded: 'nobody_present' };
  const onStage = seatOnStage(view);
  if (onStage && seats.includes(onStage)) {
    const others = seats.filter((s) => s !== onStage);
    if (!others.length) return { view: stageViewFor(onStage), layers: [whole(onStage)] };
    const strip = thumbStrip(others, w, h);
    // The main screen is everything above the strip. The performer's
    // picture is fitted inside it whole, whichever way their camera is
    // held, and the strip never moves when they turn it.
    const main = { slot: onStage, rect: { x: 0, y: 0, w, h: strip.top }, role: 'stage', label: true };
    return { view: stageViewFor(onStage), layers: [main, ...strip.layers], strip: { y: strip.y, h: strip.h } };
  }
  const degraded = onStage ? 'performer_absent' : undefined;
  if (seats.length === 1) return { view: CONVERSATION, layers: [whole(seats[0])], ...(degraded ? { degraded } : {}) };
  const { cols, rows } = gridFor(seats.length, w, h);
  // Each artist gets a tile in the frame's own shape, as large as the
  // grid allows. The tiles sit together and the block is centred, so a
  // camera held the way the show is fills its tile with nothing cut,
  // and whatever the tiles do not cover is the app's navy.
  const tw = Math.floor(Math.min(w / cols, (h / rows) * (w / h)));
  const th = Math.round(tw * (h / w));
  const y0 = Math.round((h - rows * th) / 2);
  const layers = seats.map((slot, i) => {
    const row = Math.floor(i / cols); const col = i % cols;
    const inRow = row === rows - 1 ? seats.length - row * cols : cols;   // a last row that is not full is centred
    const x0 = Math.round((w - inRow * tw) / 2);
    return { slot, rect: { x: x0 + col * tw, y: y0 + row * th, w: tw, h: th }, role: 'cell', label: true };
  });
  return { view: CONVERSATION, layers, grid: { cols, rows }, ...(degraded ? { degraded } : {}) };
}

/**
 * The row of thumbnails under the main screen (Korey, 30 Dec: "a main
 * screen with thumbnails below"). One row, centred, each box in the
 * frame's own shape, a fixed share of the frame's height, shrinking in
 * step when there are too many to fit across. Nothing is drawn over the
 * performer.
 * @returns {{ layers, y, h, top }} `top` is where the main screen ends.
 */
function thumbStrip(others, w, h) {
  const short = Math.min(w, h);
  const gap = Math.round(short * THUMB_GAP_SHARE);
  const margin = Math.round(short * THUMB_MARGIN_SHARE);
  let th = h * THUMB_HEIGHT_SHARE;
  let tw = th * (w / h);
  const room = w - 2 * margin - gap * (others.length - 1);
  if (tw * others.length > room) { tw = room / others.length; th = tw * (h / w); }
  tw = Math.floor(tw); th = Math.round(th);
  const total = tw * others.length + gap * (others.length - 1);
  const x0 = Math.round((w - total) / 2);
  // The strip keeps the height of a full-size row however many are in
  // it, so the main screen is the same size for three artists as for ten.
  const stripH = Math.round(h * THUMB_HEIGHT_SHARE);
  const y = h - margin - stripH + Math.round((stripH - th) / 2);
  const layers = others.map((slot, i) => ({ slot, rect: { x: x0 + i * (tw + gap), y, w: tw, h: th }, role: 'thumb', label: true }));
  return { layers, y: h - margin - stripH, h: stripH, top: h - 2 * margin - stripH };
}

/**
 * Where a picture of a given shape sits when it is fitted whole into a
 * box: as large as it goes without being cut or stretched, centred, the
 * rest of the box left as bars. `aspect` is width over height.
 */
export function fitWhole(box, aspect) {
  const a = Number.isFinite(aspect) && aspect > 0 ? aspect : box.w / box.h;
  const w = Math.min(box.w, box.h * a);
  const h = w / a;
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}

/** The roles a group show draws. Every one is fitted whole, never cut to its box. */
export const GROUP_ROLES = Object.freeze(['stage', 'cell', 'thumb']);
/** The bars around a fitted picture, and the tile behind a thumbnail: the app's own navy, and the surface one step up from it. */
export const GROUP_BAR_COLOUR = '#011627';
export const GROUP_TILE_COLOUR = '#0a1f2e';

// ── WHOSE SOUND GOES OUT ─────────────────────────────────────────
// Talking: everybody is heard, as in a meeting. Performing: only the
// performer. Nine other open microphones in nine other rooms, each
// playing the performance back through a speaker, is what the audience
// would otherwise hear under the song. This is the finished programme
// only (the stream and the recording); what the artists hear from each
// other is their own screen's business.
export const STAGE_SOUNDS = Object.freeze(['performer', 'everyone']);
export function soundOnAir({ mode, view, slot, sound = 'performer' } = {}) {
  if (mode !== GROUP_MODE) return true;
  const on = seatOnStage(view);
  if (!on || sound === 'everyone') return true;
  return slot === on;
}

/**
 * The host may open everybody's sound during a performance, and close
 * it again (Korey, 30 Dec: "no other user's audio should come up.
 * However host should have control to overturn"). Nobody else may.
 * It only means something while somebody is performing, and every new
 * performance starts with only the performer heard.
 */
export function decideGroupSound({ by, view = CONVERSATION, current = 'performer', want, taken = [] } = {}) {
  if (!isSeat(by) || !taken.includes(by)) return { kind: 'refused', reason: 'not_in_show' };
  if (by !== HOST_SLOT) return { kind: 'refused', reason: 'host_only_sound' };
  if (!STAGE_SOUNDS.includes(want)) return { kind: 'noop', reason: 'unknown_sound' };
  if (!seatOnStage(view)) return { kind: 'refused', reason: 'nobody_performing' };
  if ((current || 'performer') === want) return { kind: 'noop', reason: 'already_set' };
  return { kind: 'set_sound', sound: want };
}

// ── WHO IS INVITED ───────────────────────────────────────────────
// A group show is booked with the usernames of the other artists. The
// host is seat a; the invited take b onward in the order given.
export const GROUP_GUESTS_MIN = GROUP_MIN - 1;
export const GROUP_GUESTS_MAX = GROUP_MAX - 1;
export const cleanUsername = (u) => String(u ?? '').trim().toLowerCase().replace(/^@+/, '');

/**
 * The invited usernames as the route will look them up: trimmed, lower
 * case, no '@', each once, in the order given.
 * @returns {{ ok:true, names:string[] } | { ok:false, error:string }}
 */
export function cleanInvitees(list) {
  const names = [];
  for (const u of Array.isArray(list) ? list : []) {
    const name = typeof u === 'string' ? cleanUsername(u) : '';
    if (name && !names.includes(name)) names.push(name);
  }
  if (names.length < GROUP_GUESTS_MIN) return { ok: false, error: 'A group show needs at least two other artists. For one other artist, book a Versus.' };
  if (names.length > GROUP_GUESTS_MAX) return { ok: false, error: 'A group show takes up to nine other artists.' };
  return { ok: true, names };
}

/**
 * Group shows are for the launch show and are switched off afterwards
 * (Korey, 7 Dec: "rolled back after launch"). On wherever we build; on
 * production only when it is switched on by name. Switching it off stops
 * new ones being booked and touches nothing else.
 */
export function groupShowsOn(env = {}) {
  const v = String(env.LOUD_GROUP_SHOWS || '').trim().toLowerCase();
  if (v === 'on') return true;
  if (v === 'off') return false;
  return env.VERCEL_ENV !== 'production';
}

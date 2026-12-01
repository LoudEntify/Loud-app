// lib/player/liveRoomRules.js
// ─────────────────────────────────────────────────────────────
// Watching a show in its own room: the rules, with no browser, no phone
// and no LiveKit in them, so the website and the app share them and
// they run in plain Node.
//
// Korey, 1 Dec: "We had connection and disconnection issues mid show.
// We need to implement the most effective fix for the audio and video
// connection issue so that viewers do not lose artist audio or video at
// any time. Except if the artist closes the show."
//
// What "do not lose" is made of, here:
//
//   1. A viewer's connection that drops is put back, by itself, for as
//      long as the show is live. It never gives up and it never asks
//      the viewer to do anything (`createLiveLink`).
//   2. While it is being put back the screen says so, in words, in
//      the place the picture was. It never shows an error to press.
//   3. A camera going away never leaves an empty screen: the picture
//      falls back to the artist's main camera, then to any camera
//      (`onAirCamera`).
//   4. Sound and picture are separate. Losing the camera on air does
//      not touch the artist's sound.
//
// What it cannot do: if the ARTIST's phone loses its connection, there
// is nothing to show until it is back. The viewer stays in the room and
// the picture returns the moment the artist does.
// ─────────────────────────────────────────────────────────────

import { composeLayout } from '../pipeline/compositor.js';

/** 'contestant-{slot}-…' and 'camfeed-{slot}-{role}-…', as the room names them. */
export function roleOfIdentity(identity) {
  if (typeof identity !== 'string') return null;
  if (identity.startsWith('contestant-')) return 'main';
  if (identity.startsWith('camfeed-')) { const r = identity.split('-')[2] || null; return r === 'wide' ? 'main' : r; }
  return null;
}
export function slotOfIdentity(identity) {
  if (typeof identity !== 'string') return null;
  if (identity.startsWith('contestant-') || identity.startsWith('camfeed-')) return identity.split('-')[1] || null;
  return null;
}

/**
 * What the main device last said is on air, read from the room's own
 * note (its metadata). Anything unreadable is the plain answer: the
 * main camera. Returns { cut, versusView }.
 */
export function parseRoomState(metadata) {
  let m = null;
  try { m = typeof metadata === 'string' && metadata ? JSON.parse(metadata) : metadata; } catch { m = null; }
  const cut = m && typeof m.cut === 'string' && m.cut ? m.cut : 'main';
  const versusView = m && typeof m.versusView === 'string' && m.versusView ? m.versusView : null;
  return { cut, versusView };
}

/** The note the server writes for the room. Small, and only what a viewer's screen needs. */
export function roomStateFor({ cut, versusView } = {}) {
  return JSON.stringify({ cut: typeof cut === 'string' && cut ? cut : 'main', versusView: versusView || null });
}

/**
 * The camera to show for a cut, from the cameras that are sending.
 * `cameras` is [{ identity, ... }]. The asked-for camera on that side
 * of the stage, then that side's main camera, then anything from that
 * side, then anything at all: a picture is always better than none.
 */
export function onAirCamera(cameras = [], { cut = 'main', slot = 'a' } = {}) {
  const list = (Array.isArray(cameras) ? cameras : []).filter((c) => c && typeof c.identity === 'string');
  if (!list.length) return null;
  const mine = list.filter((c) => { const s = slotOfIdentity(c.identity); return !s || s === slot; });
  const want = cut === 'wide' ? 'main' : cut;
  return mine.find((c) => roleOfIdentity(c.identity) === want)
    || mine.find((c) => roleOfIdentity(c.identity) === 'main')
    || mine[0]
    || list[0];
}

/**
 * What a viewer's screen draws: one picture for a solo show, two for
 * Versus, each with where it goes as shares of the space (0 to 1).
 *
 * The Versus shapes are the compositor's own (lib/pipeline/compositor.js:
 * the two halves, or one artist full with the other in the lower right
 * corner), so a show looks the same watched here as it does recorded.
 * An artist whose camera is not there is left out and the other fills
 * the screen. Returns [] when nobody is sending.
 *
 * @returns {{ camera, slot, role:'full'|'half'|'corner', rect:{x,y,w,h} }[]}
 */
export function stageFor({ cameras = [], mode = 'solo', view = 'conversation', cut = 'main', slot = 'a', orientation } = {}) {
  const list = (Array.isArray(cameras) ? cameras : []).filter((c) => c && typeof c.identity === 'string');
  if (!list.length) return [];
  const whole = { x: 0, y: 0, w: 1, h: 1 };
  if (mode !== 'versus') return [{ camera: onAirCamera(list, { cut, slot }), slot, role: 'full', rect: whole }];
  const of = (s) => list.filter((c) => slotOfIdentity(c.identity) === s);
  const here = { a: of('a').length > 0, b: of('b').length > 0 };
  if (!here.a && !here.b) return [{ camera: list[0], slot: 'a', role: 'full', rect: whole }];
  const layout = composeLayout({ mode: 'versus', view, orientation, healthy: here });
  return layout.layers.map((layer) => ({
    // The cut is the first artist's choice among their own cameras.
    camera: onAirCamera(of(layer.slot), { cut: layer.slot === 'a' ? cut : 'main', slot: layer.slot }),
    slot: layer.slot,
    role: layer.role,
    rect: { x: layer.rect.x / layout.w, y: layer.rect.y / layout.h, w: layer.rect.w / layout.w, h: layer.rect.h / layout.h },
  })).filter((l) => l.camera);
}

/** Whose sound a viewer hears: the artists', never a camera on a stand. */
export const isPerformerIdentity = (identity) => typeof identity === 'string' && identity.startsWith('contestant-');

/** How long to wait before trying again: quick at first, never longer than eight seconds. */
export function reconnectDelayMs(attempt) {
  const n = Math.max(0, Math.floor(Number(attempt) || 0));
  return Math.min(8000, 500 * 2 ** Math.min(n, 4));
}

/** Where the viewer is in the show, for stamping a reaction or a vote. */
export function livePositionMs(show, nowMs = Date.now()) {
  const started = show?.actual_started_at ? Date.parse(show.actual_started_at) : NaN;
  return Number.isFinite(started) ? Math.max(0, nowMs - started) : 0;
}

/** A name for this viewer in the room. Viewers publish nothing; it only has to be unlike anyone else's. */
export function viewerIdentity(seed = '') {
  const tail = Math.random().toString(36).slice(2, 10);
  const clean = String(seed || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 12);
  return `viewer-${clean || 'guest'}-${tail}`;
}

/**
 * Keeps a viewer connected for as long as they are watching.
 *
 * @param connect   async () => ({ onClosed(fn), close() }) — open one
 *                  connection. It rejects if it could not be opened.
 *                  `onClosed` is called if it later drops for good.
 * @param onState   (state, detail) => void
 *                  'connecting' | 'live' | 'reconnecting' | 'stopped'
 * @param timers    { set(fn, ms), clear(id) }
 *
 * Returns { start(), stop(), retryNow(), state() }. `stop` is the only
 * thing that ends it: the viewer leaving, or the show being over.
 */
export function createLiveLink({ connect, onState = () => {}, timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id) } }) {
  let state = 'stopped';
  let conn = null;
  let attempt = 0;
  let timer = null;
  let run = 0;

  const say = (next, detail) => { state = next; try { onState(next, detail); } catch { /* a listener must not break the link */ } };
  const clearTimer = () => { if (timer != null) { timers.clear(timer); timer = null; } };

  async function open(mine) {
    if (mine !== run) return;
    clearTimer();
    let c = null;
    try {
      c = await connect();
    } catch (e) {
      if (mine !== run) return;
      again(mine, String(e?.message || e));
      return;
    }
    if (mine !== run) { try { await c?.close?.(); } catch { /* closing */ } return; }
    conn = c;
    attempt = 0;
    say('live');
    c?.onClosed?.((why) => {
      if (mine !== run || conn !== c) return;
      conn = null;
      again(mine, why ? String(why) : null);
    });
  }

  function again(mine, why) {
    if (mine !== run) return;
    const wait = reconnectDelayMs(attempt);
    attempt += 1;
    say('reconnecting', { attempt, waitMs: wait, why: why || null });
    clearTimer();
    timer = timers.set(() => { timer = null; open(mine); }, wait);
  }

  return {
    state: () => state,
    start() {
      if (state !== 'stopped') return;
      run += 1;
      attempt = 0;
      say('connecting');
      open(run);
    },
    /** Try at once: the app came back to the front, or the network returned. */
    retryNow() {
      // Only while waiting out the timer. If a try is already under
      // way there is nothing to hurry, and two at once would leave a
      // second connection open that nobody is holding.
      if (state !== 'reconnecting' || timer == null) return;
      const mine = run;
      clearTimer();
      open(mine);
    },
    async stop() {
      run += 1;
      clearTimer();
      const c = conn;
      conn = null;
      say('stopped');
      try { await c?.close?.(); } catch { /* closing */ }
    },
  };
}

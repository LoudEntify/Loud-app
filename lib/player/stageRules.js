// lib/player/stageRules.js — which camera each place on screen shows,
// when the answer is "not yet".
//
// The programme says which camera should be on air. The screen does not
// always put it there at once: a camera that has only just joined has no
// picture for a moment, and going to it straight away is the black frame
// Korey reported on 2 December. So each place on screen holds the camera
// it has until the one asked for has drawn a frame, and never for longer
// than WAIT_FOR_FIRST_FRAME_MS.
//
// The website's stage (programStage.js) does this itself, frame by
// frame. The app's stage is React, and React wants the next state from
// the last: that is what this is. Pure, so it runs in Node.

export const WAIT_FOR_FIRST_FRAME_MS = 1500;

/**
 * @param shown   what each place shows now: [{ identity, waitingFor, waitingSince } | null]
 * @param asked   what each place should show: [{ identity }]
 * @param ready   (identity) => true once that camera has drawn a frame
 * @param present (identity) => true while that camera is in the show
 * @param now     a clock in milliseconds
 * @returns { shown, changed, cuts: [{ place, from, to }], waiting }
 *   `cuts` lists the places that changed camera this time (for a
 *   transition); `waiting` is true while any place is holding for a
 *   first frame, so the caller knows to ask again soon.
 */
export function settleStage({ shown = [], asked = [], ready = () => true, present = () => true, now = Date.now() } = {}) {
  const out = [];
  const cuts = [];
  let changed = shown.length !== asked.length;
  let waiting = false;
  asked.forEach((want, i) => {
    const s = shown[i] || null;
    const to = want?.identity || null;
    if (!to || !present(to)) { out[i] = s; return; }                        // nothing to show here yet: leave what is there
    if (!s?.identity || !present(s.identity)) {                              // nothing on air here, or it has gone: take it now
      out[i] = { identity: to, waitingFor: null, waitingSince: 0 };
      if (s?.identity !== to) { changed = true; cuts.push({ place: i, from: s?.identity || null, to }); }
      return;
    }
    if (s.identity === to) {
      if (s.waitingFor) { out[i] = { identity: to, waitingFor: null, waitingSince: 0 }; changed = true; } else out[i] = s;
      return;
    }
    const since = s.waitingFor === to ? s.waitingSince : now;
    if (ready(to) || now - since >= WAIT_FOR_FIRST_FRAME_MS) {
      out[i] = { identity: to, waitingFor: null, waitingSince: 0 };
      changed = true; cuts.push({ place: i, from: s.identity, to });
      return;
    }
    waiting = true;
    if (s.waitingFor !== to) { out[i] = { identity: s.identity, waitingFor: to, waitingSince: now }; changed = true; } else out[i] = s;
  });
  return { shown: changed ? out : shown, changed, cuts, waiting };
}

/**
 * How a transition is made on a phone, as numbers a view can be driven
 * with. The website and the recorder draw a transition into a canvas
 * (lib/pipeline/compositor.js renderTransition). A phone lays the
 * incoming camera's view over the outgoing one and moves or fades it,
 * which is the same picture for a fade, a swipe, a roll and a punch, and
 * close to it for the rest.
 *
 * @param type  a key of lib/pipeline/transitions.js TRANSITIONS
 * @param u     progress, 0 to 1
 * @returns { opacity, dx, dy, scale, veil, veilColour }
 *   opacity, dx, dy (shares of the width and height) and scale are for
 *   the incoming picture; `veil` is the opacity of a sheet of
 *   `veilColour` over both, for a flash, a dip and a light leak.
 */
export function phoneTransition(type, u) {
  const t = Math.min(1, Math.max(0, Number(u) || 0));
  const ease = t * t * (3 - 2 * t);
  const hump = Math.sin(Math.PI * t);                 // nought at both ends, one in the middle
  const base = { opacity: 1, dx: 0, dy: 0, scale: 1, veil: 0, veilColour: '#000000' };
  switch (type) {
    case 'fade': return { ...base, opacity: ease };
    case 'swipe': return { ...base, dx: 1 - ease };
    case 'whip': return { ...base, dx: 1 - t * t * t * (t * (6 * t - 15) + 10) };
    case 'filmroll': return { ...base, dy: 1 - ease };
    case 'punch': return { ...base, opacity: Math.min(1, t * 3), scale: 1.18 - 0.18 * ease };
    // The cut happens under the veil at its thickest.
    case 'flash': return { ...base, opacity: t >= 0.5 ? 1 : 0, veil: hump, veilColour: '#fdfffc' };
    case 'dip': return { ...base, opacity: t >= 0.5 ? 1 : 0, veil: hump, veilColour: '#000000' };
    case 'lightleak': return { ...base, opacity: ease, veil: hump * 0.55, veilColour: '#ff9f1c' };
    // Three quick steps rather than a smooth fade.
    case 'glitch': return { ...base, opacity: t < 0.25 ? 0 : t < 0.5 ? 1 : t < 0.7 ? 0 : 1, dx: t < 0.7 ? (t < 0.25 ? 0 : 0.03) : 0 };
    default: return base;
  }
}

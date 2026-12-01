// lib/viewerLayout.js — how a show is laid out for the person watching.
//
// Korey, 1 Dec: "Make camera feed full screen for viewers just like for
// artist with the same chat box for artist and the necessary reaction/
// support button as agreed earlier. Remember this is for mobile view.
// Laptop view would not be the same except the user decides to maximise
// video view and in that case will only work and be suitable for
// landscape shows instead of portrait."
//
// The decisions, with nothing in them but the show and the screen, so
// the app and the website agree and they run in Node.
import { showOrientation } from './orientation.js';

/**
 * 'full'    the picture fills the phone and everything else sits over it
 * 'framed'  the picture is in a frame with everything beside and under it
 *
 * Framed is for YouTube, and only for YouTube: nothing may ever sit
 * over YouTube's player (docs/CLAUDE.md section 6). Every other way of
 * watching is our own picture and may be covered by our own buttons.
 */
export function viewerLayout(show) {
  return (show?.delivery || 'youtube') === 'youtube' ? 'framed' : 'full';
}

/**
 * How the picture is fitted to the screen it is given.
 *
 * 'cover' fills the screen and crops what does not fit. Right when the
 * show and the screen are the same way up: a portrait show on an
 * upright phone loses a sliver at most.
 *
 * 'contain' shows all of the picture, with bars. Right when they are
 * not the same way up: filling an upright phone with a landscape show
 * would cut away two thirds of it.
 */
export function pictureFit(show, { width = 0, height = 0 } = {}) {
  const screenIsUpright = height >= width;
  const showIsUpright = showOrientation(show) !== 'landscape';
  return screenIsUpright === showIsUpright ? 'cover' : 'contain';
}

/** How many messages sit over the picture. More than this covers the artist's face. */
export const BUBBLES_SHOWN = 4;

/** The newest few messages, oldest first, for the bubbles over the picture. */
export function bubblesFor(comments, shown = BUBBLES_SHOWN) {
  const list = Array.isArray(comments) ? comments.filter((c) => c && c.id != null && typeof c.body === 'string') : [];
  return list.slice(-Math.max(0, shown));
}

/**
 * What the Vote button is telling the viewer.
 *   'none'     nothing is open
 *   'waiting'  something is open and this viewer has not answered it
 *   'done'     they have answered, or it is a question with nothing to pick
 */
export function voteButtonState({ prompt = null, myVote = null } = {}) {
  if (!prompt) return 'none';
  const options = Array.isArray(prompt.options) ? prompt.options : [];
  if (!options.length) return 'done';
  return myVote == null ? 'waiting' : 'done';
}

/**
 * On a laptop the show stays in its frame. It can be made full screen
 * only when that suits it: a landscape show on a screen wider than it
 * is tall. A portrait show full screen on a laptop is a thin strip with
 * two thirds of the screen empty, so it is not offered.
 */
export function canMaximise(show, { width = 0, height = 0 } = {}) {
  return viewerLayout(show) === 'full' && showOrientation(show) === 'landscape' && width > height;
}

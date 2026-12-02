// lib/keyboardSpace.js — how far the keyboard covers a part of the screen.
//
// Korey, 2 Dec, from a real phone: "Keyboard covers chat box and any
// typing box for artist, check for viewers too and fix all."
//
// The app used to rely on Android shrinking the window when the
// keyboard opened. Since Android 15 an app drawn edge to edge (which
// this one is) is not shrunk: the keyboard is laid over it and the app
// is told where the keyboard is. So each place that holds a typing box
// has to move itself, by exactly as much as the keyboard covers it.
//
// The sum is done against where the keyboard's top edge is on screen,
// not against the keyboard's reported height. On a phone that does
// still shrink the window the two differ, and using the edge gives
// nought there, which is right: nothing is covered.

/**
 * @param containerBottomY  the bottom edge of the thing holding the typing box, in screen points
 * @param keyboardTopY      the top edge of the keyboard, in screen points (null when it is away)
 * @returns how many points of the container the keyboard covers, never negative
 */
export function keyboardCover(containerBottomY, keyboardTopY) {
  const bottom = Number(containerBottomY);
  const top = Number(keyboardTopY);
  if (!Number.isFinite(bottom) || !Number.isFinite(top) || top <= 0) return 0;
  return Math.max(0, Math.round(bottom - top));
}

/**
 * Where something that normally sits `restBottom` above the bottom of
 * the screen should sit while the keyboard is up: just clear of the
 * keyboard, and never lower than where it rests.
 */
export function bottomAboveKeyboard(restBottom, cover, gap = 8) {
  const rest = Math.max(0, Number(restBottom) || 0);
  const c = Math.max(0, Number(cover) || 0);
  return c > 0 ? Math.max(rest, c + gap) : rest;
}

// lib/freshList.js — a list on screen that keeps up with what is true.
//
// Korey, 2 Dec, from a real phone: "discovery is not showing uploaded
// picture/video for show advert." Staging showed why. The show was
// booked at 09:28 with a video cover. The phone asked for that cover
// while the booking form was open and never again. Discover had loaded
// its feed once, when the app opened, and had no reason to load it a
// second time, so a show booked afterwards was not in it until the app
// was closed and opened. The Live tab did the same.
//
// The rules here are the arithmetic; the hook that follows them on the
// phone is native/src/useFreshOnFocus.js. No I/O and no React.

/** How often a list on screen asks again, and the least time between two asks. */
export const FRESH_EVERY_MS = 20_000;
export const FRESH_MIN_GAP_MS = 4_000;

/** Is it time to ask again? Never twice inside the gap, whatever the reason. */
export function dueForReload({ lastAskedAt = 0, now = Date.now(), minGapMs = FRESH_MIN_GAP_MS } = {}) {
  return now - (Number(lastAskedAt) || 0) >= minGapMs;
}

/** One card's identity, the same whether it came from this load or the last. */
export function cardKey(card) {
  if (!card) return '';
  if (card.show?.id) return `show:${card.show.id}`;
  if (card.recording?.id) return `recording:${card.recording.id}`;
  return `${card.kind || 'card'}`;
}

/**
 * What of a card a viewer can see change: which show, whether it is
 * live, its cover, its title, who is watching. Two feeds that agree on
 * all of it are the same feed, and the screen is left alone.
 */
function cardFace(card) {
  const s = card?.show; const r = card?.recording;
  return [cardKey(card), card?.kind || '', s?.derived_state || '', s?.cover_url || '', s?.title || r?.title || '', s?.viewers ?? '', s?.delivery || '', s?.youtube_video_id || ''].join('|');
}

export function sameFeed(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (cardFace(a[i]) !== cardFace(b[i])) return false;
  return true;
}

/**
 * Where the card the viewer is looking at sits in the new list.
 * The same card if it is still there, wherever it has moved to;
 * otherwise the same place, kept inside the list.
 */
export function placeAfterReload(before, after, activeIndex = 0) {
  const list = Array.isArray(after) ? after : [];
  if (!list.length) return 0;
  const was = Array.isArray(before) ? before[activeIndex] : null;
  if (was) {
    const at = list.findIndex((c) => cardKey(c) === cardKey(was));
    if (at >= 0) return at;
  }
  return Math.min(Math.max(0, activeIndex), list.length - 1);
}

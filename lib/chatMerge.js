// lib/chatMerge.js
// ─────────────────────────────────────────────────────────────
// Adding chat messages to the list on screen, once each.
//
// Korey, 1 Dec, from a real device: "When I send a message in a show it
// appears twice. Check why and fix for artist and viewer."
//
// Why: a screen shows your own message the moment the server accepts
// it, and it also asks the server every few seconds for messages newer
// than the last one it has seen. The phone's two screens added your
// message on sending and did not move "the last one seen" past it, so
// the next ask brought the same message back and it was added again.
// The browser's viewer screen already guarded against this; the phone's
// viewer screen and both artist consoles did not.
//
// One rule for every screen now: a message is identified by its id, and
// an id that is already on screen is never added a second time, however
// it arrives. Imports nothing.
// ─────────────────────────────────────────────────────────────

/**
 * `prev` with `incoming` added, each message once, oldest first, cut to
 * the newest `keep`. `incoming` can be one message or a list. Anything
 * without an id is dropped: it cannot be told apart from a repeat.
 */
export function mergeComments(prev = [], incoming = [], keep = 100) {
  const have = new Set();
  const out = [];
  const add = (c) => {
    if (!c || c.id === undefined || c.id === null || have.has(c.id)) return;
    have.add(c.id);
    out.push(c);
  };
  (Array.isArray(prev) ? prev : []).forEach(add);
  (Array.isArray(incoming) ? incoming : [incoming]).forEach(add);
  // Same list in, same list out, so a poll that brought nothing new
  // does not redraw the chat.
  if (Array.isArray(prev) && out.length === prev.length && out.length <= keep) return prev;
  return out.slice(-Math.max(1, keep));
}

/** The newest id seen, after `incoming`. Never goes backwards. */
export function newestCommentId(cursor = 0, incoming = []) {
  let top = Number.isFinite(Number(cursor)) ? Number(cursor) : 0;
  for (const c of Array.isArray(incoming) ? incoming : [incoming]) {
    const id = Number(c?.id);
    if (Number.isFinite(id) && id > top) top = id;
  }
  return top;
}

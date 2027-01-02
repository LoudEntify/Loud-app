// lib/messages.js — the rules of a direct message, with nothing server-only
// in it so a check can read them.
export const MAX_MESSAGE = 1000;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function checkMessage({ to, body }, from) {
  if (!UUID.test(String(to || ''))) return { error: 'Choose who the message is for.' };
  if (to === from) return { error: 'You cannot message yourself.' };
  const text = String(body || '').trim();
  if (!text) return { error: 'Write something first.' };
  if (text.length > MAX_MESSAGE) return { error: `A message can be up to ${MAX_MESSAGE} characters.` };
  return { to, body: text };
}

/** Newest first in, one row per other person out, with how many are unread. */
export function conversations(rows, me) {
  const by = new Map();
  for (const m of rows) {
    const other = m.sender_id === me ? m.recipient_id : m.sender_id;
    if (!by.has(other)) by.set(other, { userId: other, last: m.body, at: m.created_at, mine: m.sender_id === me, unread: 0 });
    if (m.recipient_id === me && !m.read_at) by.get(other).unread += 1;
  }
  return [...by.values()];
}

// Filters for "between these two people". Only account ids that have the
// shape of an id are ever put into one.
const ids = (a, b) => { if (!UUID.test(String(a)) || !UUID.test(String(b))) throw new Error('not an account id'); };
export function between(a, b, from = 'sender_id', to = 'recipient_id') {
  ids(a, b);
  return [[a, b], [b, a]].map(([x, y]) => `and(${from}.eq.${x},${to}.eq.${y})`).join(',');
}

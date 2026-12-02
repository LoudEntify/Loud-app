// lib/performerSeat.js — one performer per artist in a show's room.
//
// Found on 2 December while reading why "manual controls does not work
// on mobile or desktop". Opening the website's console on a laptop while
// the show was running on the phone put the laptop in the room as a
// SECOND performer for the same artist: its webcam as another main
// camera and its microphone as another voice. Viewers are shown the
// first main camera they find and hear every performer, so they could
// be looking at the laptop's webcam and hearing two microphones, while
// the phone's own screen showed nothing wrong.
//
// The rule now: an artist's seat in a show is held by one device. A
// second device asking for it is told the seat is taken, and may take
// it over only by saying so. The same device coming back (it dropped,
// the app was closed and opened) is always let in, and what it left
// behind in the room is cleared away.
//
// Pure: the route gives it who is in the room and gets back what to do.

/**
 * @param present   the performers in the room: [{ identity, device }]
 * @param slot      the seat being asked for ('a' | 'b')
 * @param device    a name for the device asking, the same every time it asks; null from an app too old to send one
 * @param takeover  true when the person has said "perform from this device instead"
 * @returns { allow, remove: [identity], reason }
 */
export function seatVerdict({ present = [], slot = 'a', device = null, takeover = false } = {}) {
  const inSeat = (Array.isArray(present) ? present : []).filter((p) => typeof p?.identity === 'string' && p.identity.startsWith(`contestant-${slot}-`));
  if (!inSeat.length) return { allow: true, remove: [], reason: null };
  const mine = device ? inSeat.filter((p) => p.device && p.device === device) : [];
  const others = inSeat.filter((p) => !mine.includes(p));
  // Only what this device left behind: clear it and come in.
  if (!others.length) return { allow: true, remove: mine.map((p) => p.identity), reason: null };
  if (takeover) return { allow: true, remove: inSeat.map((p) => p.identity), reason: null };
  // An app from before this rule sends no name. It is let in as it
  // always was: refusing it would lock an artist out of their own show
  // after a drop, which is worse than the fault this file is here for.
  if (!device) return { allow: true, remove: [], reason: null };
  return { allow: false, remove: [], reason: 'Your show is already running on another device.' };
}

/** A device name made safe to carry in a room: short, plain characters only. Null when there is none. */
export function cleanDevice(value) {
  if (typeof value !== 'string') return null;
  const v = value.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48);
  return v.length >= 6 ? v : null;
}

/** The device a participant's note names, or null. */
export function deviceOfMetadata(metadata) {
  try { const m = typeof metadata === 'string' && metadata ? JSON.parse(metadata) : metadata; return cleanDevice(m?.device); } catch { return null; }
}

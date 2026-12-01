// lib/roomSubscriptions.js
// ─────────────────────────────────────────────────────────────
// What a device takes from a show's room, decided per track.
//
// Korey, 1 Dec, on a real device: "I can hear what I am singing on the
// artist device. That should not be. Only viewers should hear the
// artist when they are live."
//
// Every device in a room used to take everything in it, sound
// included. That was harmless while a room held one phone. It stopped
// being harmless when cameras added from the app began following the
// artist into the show: each of them is in the show room, and so is any
// other device signed in as the same artist. Any of those could play
// the artist's own microphone out loud beside them.
//
// So nothing is taken by default, and each device says what it wants:
//   see   pictures. The main device needs them (it draws the cameras);
//         a camera on a stand does not.
//   hear  'others' means the OTHER artist in a Versus show, and only
//         them: never anything from this artist's own side of the
//         stage, which is this artist's own voice coming back.
//
// Imports nothing.
// ─────────────────────────────────────────────────────────────

/** 'contestant-{slot}-…' and 'camfeed-{slot}-…', as the room names them: whose side of the stage a device is on. */
export function slotOfIdentity(identity) {
  if (typeof identity !== 'string') return null;
  if (identity.startsWith('contestant-') || identity.startsWith('camfeed-')) return identity.split('-')[1] || null;
  return null;
}

/**
 * Should this device take that track?
 *
 * @param kind           'video' | 'audio'
 * @param myIdentity     this device's identity in the room
 * @param theirIdentity  the identity of whoever published the track
 * @param see            does this device draw other cameras
 * @param hear           'others' | 'nobody'
 */
export function wantsTrack({ kind, myIdentity, theirIdentity, see = false, hear = 'nobody' } = {}) {
  if (kind === 'video') return Boolean(see);
  if (kind !== 'audio' || hear !== 'others') return false;
  const mine = slotOfIdentity(myIdentity);
  const theirs = slotOfIdentity(theirIdentity);
  return Boolean(mine) && Boolean(theirs) && theirs !== mine;
}

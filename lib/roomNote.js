// lib/roomNote.js — the server tells a show's room which camera is on air.
import 'server-only';
import { RoomServiceClient } from 'livekit-server-sdk';
import { programNote } from './program.js';

// Viewers watching in the show's own room draw the picture themselves,
// so each of them has to know which camera the artist has cut to. The
// main device already tells the server on every heartbeat, and at once
// when the cut changes (app/api/artist/shows/[id]/tick). The server
// writes it on the room as its note (LiveKit calls it metadata), and
// LiveKit hands a changed note to everyone in the room straight away.
//
// Why through the server and not from the artist's phone to the room:
// the cut is show state, and show state is ours (docs/CLAUDE.md section
// 4 rule 4). It also means a camera on a stand, or a viewer, can never
// tell everyone else what is on air.

// What was last written, per room, so a heartbeat that changes nothing
// costs nothing. Per server instance: a second instance writes once
// more, which is harmless.
const last = new Map();

/**
 * Write the room's note if it has changed. Never throws: a note that
 * could not be written leaves viewers on the camera they were on, which
 * is not a reason to fail a heartbeat.
 */
export async function pushRoomState(room, { program = null, cut, versusView, showLook = null, stageSound = null, now = false } = {}) {
  if (!room) return { ok: false, reason: 'no room' };
  // The whole programme (lib/program.js): the camera on air, the look on
  // each camera and how cuts are made. `cut` alone is still accepted
  // from a caller that only knows the camera.
  const note = programNote(program || { cut }, { versusView, showLook, stageSound });
  // Written again every half minute even when nothing has changed: a
  // room that emptied and was opened again has lost its note, and this
  // is what gives it back.
  // `now` is for a change somebody just made: it is written whatever
  // this server thinks the room already says, because another server
  // may have written something else since.
  const had = last.get(room);
  if (!now && had && had.note === note && Date.now() - had.at < 30_000) return { ok: true, changed: false };
  const url = process.env.LIVEKIT_URL;
  const key = process.env.LIVEKIT_API_KEY;
  const secret = process.env.LIVEKIT_API_SECRET;
  if (!url || !key || !secret) return { ok: false, reason: 'no livekit' };
  try {
    await new RoomServiceClient(url, key, secret).updateRoomMetadata(room, note);
    last.set(room, { note, at: Date.now() });
    if (last.size > 500) last.delete(last.keys().next().value);
    return { ok: true, changed: true };
  } catch (e) {
    return { ok: false, reason: String(e?.message || e).slice(0, 160) };
  }
}

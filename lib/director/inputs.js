// lib/director/inputs.js — what a decision in a show is made among: the
// artist's direction settings and the paired cameras in the show's room.
//
// Moved out of the heartbeat route on 19 Dec 2026 so the decision log
// (lib/director/decisionLog.js) can record the same facts beside a cut
// made by a person as the director uses to make its own.
import { directionFromRow } from '../direction.js';
import { isPresentPairing } from '../pairingLiveness.js';

// What the director decides from: the artist's direction and the paired
// cameras in the show's room. Neither changes from one heartbeat to the
// next, and a show's heartbeats arrive every few seconds from every open
// device, so they are kept for a few seconds per server process rather
// than read on every one. The cost: a change of pace on the board, or a
// camera joining, reaches the director within DIRECTOR_INPUTS_MS.
export const DIRECTOR_INPUTS_MS = 6000;
const inputsKept = new Map();
export async function directorInputs(admin, show) {
  const had = inputsKept.get(show.id);
  if (had && Date.now() - had.at < DIRECTOR_INPUTS_MS) return had;
  const [{ data: directionRow }, { data: pairings }] = await Promise.all([
    admin.from('direction_settings').select('settings').eq('artist_id', show.artist_id).maybeSingle(),
    admin.from('camfeed_pairings').select('id, role, used_at, last_seen_at, revoked_at').eq('created_by', show.artist_id).is('revoked_at', null).eq('target_room', show.room_name),
  ]);
  const kept = { at: Date.now(), settings: directionFromRow(directionRow), cameras: (pairings || []).filter((row) => isPresentPairing(row)).map((row) => ({ id: row.id, role: row.role })) };
  inputsKept.set(show.id, kept);
  if (inputsKept.size > 500) inputsKept.delete(inputsKept.keys().next().value);
  return kept;
}


/** The cuts there are to choose between: the artist's own device is always one, plus each paired camera that is here. */
export const cutsPresent = (inputs) => ['main', ...((inputs?.cameras || []).map((c) => (c.role === 'wide' ? 'main' : c.role)))];

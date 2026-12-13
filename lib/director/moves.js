// lib/director/moves.js — the director's moves inside a shot.
//
// Korey, 8 Dec 2026, on the limits of the first director: "Can you fix
// all the limits stated above ... Remember we have tested all these
// functions before."
//
// The director (lib/director/autoCut.js) cuts between cameras. This is
// what it does with a camera once it is on it: a slow push in, a pan, or
// a bop, as the pilot's director did and as the device tests proved on
// the phone's own lens (lib/camera/zoomPlan.js). The move is performed
// by the camera, so it is in the picture that camera sends and every
// viewer sees it, whichever way they are receiving the show.
//
// THE RULES
//   1. Only on a paired phone that reports its camera (an app from 8
//      Dec 2026). A computer's webcam has no lens to move.
//   2. Only the moves the artist has left switched on (lib/direction.js
//      techniques: zoom, pan, bop).
//   3. Not on every shot: a move on every cut is a tic. About four shots
//      in ten, and never two shots running.
//   4. A push in is remembered (`home`), and the camera is put back
//      while it is off air, so every visit starts from the framing the
//      artist set.
//   5. Worked out from the show and the cut number, like the cuts, so
//      every server process agrees.
//
// Pure. Tested in tests/director-moves.test.mjs.
import { normaliseDirection } from '../direction.js';
import { steady } from './autoCut.js';
import { ROOM_TO_MOVE_ZOOM } from '../techniques.js';

export const MOVE_CHANCE = 0.4;
/** How far a push in goes, as a share of the zoom it starts from. */
export const PUSH_IN = 1.25;

/**
 * The move for the shot the director has just cut to, or null.
 *
 * @param settings  the artist's direction
 * @param seed      the show id
 * @param cutSeq    the programme's cut number after this cut
 * @param device    what the phone reports: { zoom, limits: { min, max } }
 * @param holdMs    how long the shot will be held
 * @returns { move, home } | null   `home` is the zoom to come back to
 */
export function directorMove({ settings = null, seed = '', cutSeq = 0, device = null, holdMs = 6000 } = {}) {
  if (!device || !device.limits) return null;
  const s = normaliseDirection(settings);
  const zoom = Number(device.zoom) || 1;
  const canPush = s.techniques.zoom && device.limits.max > zoom + 0.05;
  // A pan and a bop need room to move in: below 1.5x the phone refuses
  // them (lib/camera/zoomPlan.js MIN_PAN_ZOOM) and the shot would simply
  // sit still. Found 13 Dec: the director was choosing them on cameras
  // at 1x, so two of its three moves did nothing. It now offers them
  // only to a camera that is already tight enough, and never moves a
  // camera in by itself to make room: the framing is the artist's.
  const room = zoom >= ROOM_TO_MOVE_ZOOM - 0.01;
  const kinds = [...(canPush ? ['zoom'] : []), ...(s.techniques.pan && room ? ['pan'] : []), ...(s.techniques.bop && room ? ['bop'] : [])];
  if (!kinds.length) return null;
  // Rule 3: this shot, and not the last one this camera's turn came round on.
  if (steady(`${seed}:move`, cutSeq) >= MOVE_CHANCE) return null;
  if (cutSeq >= 2 && steady(`${seed}:move`, cutSeq - 2) < MOVE_CHANCE) return null;
  const kind = kinds[Math.floor(steady(`${seed}:kind`, cutSeq) * kinds.length) % kinds.length];
  const durationMs = Math.round(Math.min(8000, Math.max(1500, holdMs * 0.8)));
  if (kind === 'zoom') {
    const to = Math.round(Math.min(device.limits.max, zoom * PUSH_IN) * 10) / 10;
    return { move: { type: 'zoom', to, durationMs }, home: zoom };
  }
  if (kind === 'pan') return { move: { type: 'pan', direction: steady(`${seed}:dir`, cutSeq) < 0.5 ? 'left' : 'right', durationMs }, home: null };
  return { move: { type: 'bop', direction: 'left-right', bpm: 120, durationMs }, home: null };
}

/** Putting a camera back after a push in, while it is off air. Null when it has nowhere to go back to. */
export function homeMove(remote) {
  const home = Number(remote?.home);
  if (!Number.isFinite(home) || home <= 0) return null;
  return { move: { type: 'zoom', to: home, durationMs: 300 }, home: null };
}

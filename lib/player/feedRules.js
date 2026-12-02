// lib/player/feedRules.js — what a viewer receives.
//
// Korey, 2 Dec, 15:00, on the build that sent every camera to every
// viewer so a cut could be instant: "No that should not be the case. The
// viewer should only receive the final product, not all 3 cameras at
// once. Viewer is viewing final product, so cuts should happen elsewhere
// while viewer receives final product."
//
// ── THE FINAL PRODUCT ─────────────────────────────────────────
// The show is composed once: the cut, the look on each camera and the
// transition are drawn into one picture by LiveKit's recorder running
// our own page (/egress/program), which is the stage a viewer's page
// used to run for itself. That one picture and its sound are sent into
// a second room, the AUDIENCE ROOM, as a single stream. A viewer joins
// the audience room and receives that stream and nothing else. The
// cameras are in the show's own room, where the artist, the controller
// and the recorder are, and a viewer is never in it.
//
// ── WHEN THERE IS NO FINAL PRODUCT ────────────────────────────
// The show must never stop. If the composed stream is not there (the
// recorder did not start, or it stopped), a viewer falls back to the
// show's own room and is sent ONE camera, the one on air, with the
// artist's sound. On a cut the next camera is asked for, shown when its
// first frame has arrived, and the old one is let go. So even then a
// viewer never receives every camera at once: one, and for the moment
// of a cut, two.
//
// Pure rules. The website's player, the phone's and the tests read them.

/** The one stream of a show's final product is published under a name that starts with this. */
export const PROGRAM_PREFIX = 'program-';
export const isProgramIdentity = (identity) => typeof identity === 'string' && identity.startsWith(PROGRAM_PREFIX);
/** The name the final product is published under for a show's room. */
export const programIdentityFor = (room) => `${PROGRAM_PREFIX}${String(room || '').slice(0, 48)}`;

/** The room viewers are in, for a show whose cameras are in `room`. */
export function audienceRoomOf(room) {
  const r = String(room || '');
  return r ? `${r}-audience` : '';
}

/** How long a viewer goes without the final product's picture, while it is in the room, before being sent the camera on air instead. */
export const PROGRAM_WAIT_MS = 5000;
/** The same, when it has left the room altogether: it is not coming back by itself, so the wait is short. */
export const PROGRAM_GONE_MS = 1500;
/**
 * How long a viewer who is being sent the camera on air waits before
 * asking whether the final product is there now. Often in the first
 * minute, because that is a show starting: the recorder takes some
 * seconds to come up, and the people who were waiting for the show are
 * the ones who arrive before it has.
 */
export function recheckDelayMs(sinceMs) {
  return Number(sinceMs) < 60000 ? 5000 : 30000;
}
/** After the final product was said to be there and was not, how long before it is tried again. */
export const PROGRAM_RETRY_MS = 120000;

/**
 * A viewer's name in a room, made safe. A viewer may never be taken for
 * an artist's device, a camera, a controller or the final product by
 * the name it chose, so anything not shaped like a viewer's name is
 * replaced.
 */
export function cleanViewerName(name) {
  const n = String(name || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
  return /^viewer-[A-Za-z0-9_-]+$/.test(n) ? n : `viewer-guest-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Which room a viewer should be in. `inAudienceRoom` is who the server
 * found in the audience room: [{ identity }].
 */
export function feedModeFor(inAudienceRoom = []) {
  return (Array.isArray(inAudienceRoom) ? inAudienceRoom : []).some((p) => isProgramIdentity(p?.identity)) ? 'program' : 'direct';
}

/**
 * What to ask the room for.
 *
 * @param mode       'program' | 'direct'
 * @param available  everyone publishing: [{ identity }]
 * @param asked      the cameras that should be on screen (identities), from the programme
 * @param shown      the cameras that are on screen now (identities): a camera being cut away from is kept until the cut has been made
 * @param isPerformer (identity) => true for an artist's own device, whose sound is the show's sound
 * @returns { video: [identity], audio: [identity] }
 */
export function feedPlan({ mode = 'direct', available = [], asked = [], shown = [], isPerformer = () => false } = {}) {
  const here = new Set((available || []).map((p) => p?.identity).filter(Boolean));
  if (mode === 'program') {
    const program = [...here].filter(isProgramIdentity);
    return { video: program, audio: program };
  }
  const video = [];
  for (const id of [...(asked || []), ...(shown || [])]) if (id && here.has(id) && !isProgramIdentity(id) && !video.includes(id)) video.push(id);
  return { video, audio: [...here].filter((id) => isPerformer(id) && !isProgramIdentity(id)) };
}

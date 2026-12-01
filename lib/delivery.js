// lib/delivery.js
// ─────────────────────────────────────────────────────────────
// Where viewers watch from.
//
// Korey, 1 Dec: "We need to decouple YouTube for viewers for now. Not
// delete. Just decouple and let viewers watch live through Loudentify,
// with viewer count etc."
//
// Until now a show was delivered by YouTube: the broadcast was made on
// the artist's channel when the show was booked, the picture went there,
// and the viewer's screen was a YouTube player with our controls around
// it. That brought YouTube's rules and set-up into every test, and a
// delay of many seconds between the artist and the people watching.
//
// For now viewers watch on Loudentify itself: they join the show's own
// room and see the camera that is on air, directly. YouTube is not
// removed. Every piece of it is still here (the connection screen, the
// broadcast lifecycle, the player) behind ONE switch,
// LOUD_VIEWER_DELIVERY=youtube, and with that switch off nothing in
// the YouTube path runs. docs/CLAUDE.md section 4 rule 4 is what made
// this a switch: delivery has always sat behind PlayerSource.
//
// Imports nothing.
// ─────────────────────────────────────────────────────────────

/** Watching in the show's own room. */
export const OWN_DELIVERY = 'loudentify-live';

/** Is YouTube delivery switched on for this environment? Off unless asked for by name. */
export const youtubeDeliveryOn = (env = {}) => String(env.LOUD_VIEWER_DELIVERY || '').toLowerCase() === 'youtube';

/**
 * The delivery a newly booked show gets.
 *
 * `youtubeReady` is whether this environment is set up to make real
 * YouTube broadcasts. `override` is NEXT_PUBLIC_PLAYER_SOURCE_OVERRIDE,
 * which forces one kind (the test suites force 'fixture').
 */
export function deliveryForNewShow({ env = {}, youtubeReady = false, override = null } = {}) {
  if (override) return override;
  // No LiveKit and no YouTube: a local or test environment. The fixture
  // is the only thing that can play there, as before.
  if (!youtubeReady && !env.LIVEKIT_URL) return 'fixture';
  if (youtubeReady && youtubeDeliveryOn(env)) return 'youtube';
  return OWN_DELIVERY;
}

/**
 * The delivery a viewer is given for a show that already exists.
 *
 * Shows booked before the switch carry 'youtube' on their row. With
 * YouTube switched off they are watched on Loudentify like any other,
 * which is what "decouple, not delete" means for a show already in the
 * diary. A fixture show stays a fixture.
 */
export function viewerDelivery(rowDelivery, env = {}) {
  if (rowDelivery === 'fixture') return 'fixture';
  if (rowDelivery === 'youtube' && youtubeDeliveryOn(env)) return 'youtube';
  if (rowDelivery === 'loudentify-llhls') return 'loudentify-llhls';
  return OWN_DELIVERY;
}

/** Does this show use YouTube at all, for the lifecycle that makes and watches broadcasts? */
export const usesYouTube = (show, env = {}) => viewerDelivery(show?.delivery, env) === 'youtube';

/**
 * What the artist's phone does with the server's answer when it asks to
 * be put back in its show after a drop. `status` is the HTTP status, or
 * 0 when there was no answer at all.
 *   'again'  no signal, a timeout, too many requests, or the server
 *            having a bad moment: try again
 *   'stop'   a plain no (the show is over, it is not their show)
 */
export function rejoinVerdict(status) {
  const n = Number(status) || 0;
  if (n === 0 || n === 408 || n === 429 || n >= 500) return 'again';
  return 'stop';
}

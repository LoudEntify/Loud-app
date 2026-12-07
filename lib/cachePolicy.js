// What the CDN may keep, and for how long.
//
// ── WHY THIS EXISTS ───────────────────────────────────────────
// Korey, 1 Dec: "this app is one that thousands, and tens to hundreds
// of thousands, will use at the same time. It should work smoothly."
//
// A viewer's screen asks the server two things over and over for as
// long as the show is on: what is the state of this show (every five
// seconds) and are there new comments (every three). Until this file,
// every one of those questions from every viewer reached our own server
// and then the database:
//
//     100,000 viewers ÷ 5 s  =  20,000 requests a second for the show
//     100,000 viewers ÷ 3 s  =  33,333 requests a second for the chat
//
// and the show request made up to seven database reads each. No
// database plan answers that. And nearly all of it was the same
// question getting the same answer: the state of one show is the same
// for everybody watching it.
//
// So the answer is stored at the edge of the network for a moment and
// handed to everyone who asks in that moment. One request reaches us
// per show per two seconds, whether ten people are watching or a
// hundred thousand. ARCHITECTURE.md says "the database is the hard
// limit"; this is the first thing that takes viewers off it.
//
// ── THE ONE RULE THAT MAKES IT SAFE ───────────────────────────
// Only an answer that is THE SAME FOR EVERYONE may be stored. Nothing
// about one viewer (their vote, who they follow, their reminders) is
// ever in a stored answer. Those come from a separate request that
// carries the viewer's sign-in, is never stored, and is made once when
// they join rather than every five seconds
// (app/api/viewer/show/[id]/me/route.js).
//
// The network enforces half of this for us: Vercel's CDN will not store
// a response to a request that carried an Authorization header
// (vercel.com/docs/caching/cdn-cache, "Cacheable response criteria").
// The routes enforce the other half by choosing the header from whether
// the request was anonymous, with isAnonymous() below.
//
// ── THE NUMBERS ───────────────────────────────────────────────
// s-maxage              how long an answer counts as fresh
// stale-while-revalidate after that, how long the old answer may still
//                       be handed out while ONE request fetches a new
//                       one, so an expiry is never a stampede
// stale-if-error        if we are down, how long the last good answer
//                       keeps being served. "The show must never stop"
//                       (docs/CLAUDE.md §4): a viewer keeps their
//                       screen through a blip on our side.
//
// A viewer therefore sees show state at most about five seconds old,
// against a five-second poll that could already be that late. Chat is
// held for one second.

/** The state of a show: the same for every viewer of it. */
export const PUBLIC_SHOW_CACHE = 'public, s-maxage=2, stale-while-revalidate=3, stale-if-error=30';

/** New comments since a given one: the same for every viewer who has seen up to that one. */
export const PUBLIC_CHAT_CACHE = 'public, s-maxage=1, stale-while-revalidate=2, stale-if-error=15';

/** Anything about one person. Never stored anywhere but their own device, and not there either. */
// Three numbers on the early access page (how many artists and fans
// have joined). Every visitor asks for them, and each answer is two
// counts on the database, so they are worked out at most once in
// fifteen seconds however many people are looking. A count that is a
// few seconds old is still the count.
export const PUBLIC_COUNT_CACHE = 'public, s-maxage=15, stale-while-revalidate=60, stale-if-error=300';

export const PRIVATE_NO_STORE = 'private, no-store';

/** True when a request carries no sign-in, which is the only kind whose answer may be shared. */
export const isAnonymous = (request) => !request?.headers?.get?.('authorization');

/**
 * How many requests a second reach our own server.
 *
 * Without a cache: everyone who asks. With one: at most one per stored
 * answer per freshness window, however many are asking. `variants` is
 * how many different answers are live at once (shows on air; or for
 * chat, shows times the handful of "since comment N" positions viewers
 * are at).
 */
export function originRequestsPerSecond({ viewers, intervalS, cacheS = 0, variants = 1 } = {}) {
  const asked = viewers / intervalS;
  if (!(cacheS > 0)) return asked;
  return Math.min(asked, variants / cacheS);
}

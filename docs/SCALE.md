# Scale: what holds today, what does not, and the order to fix it

Written 1 December 2026, after Korey asked that the app stay smooth with thousands to hundreds of thousands of people using it at once.

This is a list of facts read from the code and the staging database, with the arithmetic shown. It is not a guarantee. Nothing here has been load tested, and until it has, the numbers are what the design implies, not what a busy night has proved. The load test is item 1 of "What is left".

## Two different things

"Smooth" is two separate questions, and they have different answers.

1. **Does one person's app feel quick?** That is decided on their own phone. The number of other people online makes no difference to it. The lag Korey felt on 1 December was this kind, and it is fixed in `native/src/trackController.js` (see `docs/DECISIONS.md`, 1 December).
2. **Does the service stay up when a lot of people arrive?** That is decided on the servers and the database. The rest of this document is about this.

## Who the people are

Under YouTube delivery (`docs/ARCHITECTURE.md` v2), the picture reaches viewers from YouTube, so the video itself is not our load however many are watching. What is ours:

- **Viewers:** the show's state, the chat, votes, reactions, and watch-time counting. This is where the big numbers are.
- **Artists:** one live room each (LiveKit), the console, the compositor and egress per live show. Tens to hundreds at once, not hundreds of thousands. Capped per region at launch by design.

## The viewer read path

Every viewer's screen asks two questions for as long as a show is on.

| Question | How often | At 100,000 viewers, before | After 1 December |
|---|---|---|---|
| What is the state of this show? | every 5 s | 20,000 requests a second, up to 7 database reads each | about 1 request every 2 s per live show |
| Any new comments? | every 3 s | 33,333 requests a second | about 1 to 4 a second per live show |

**Before:** every one of those requests reached our own server and then the database. No database plan answers 50,000 requests a second.

**After (`lib/cachePolicy.js`):** the answer to both questions is the same for everyone watching the same show. It is now stored at the edge of the network for one or two seconds and handed to everyone who asks in that time. The load on our server stops depending on the size of the audience. It depends on the number of shows on air.

What makes that safe is one rule: nothing about one viewer is ever in a shared answer. A viewer's own vote, follows and reminders moved to a separate request (`/api/viewer/show/[id]/me`) that is signed-in, never stored, and made once when they open the show.

The chat question also has an index now (`20261201090000`), so it reads only the new comments and not the whole chat.

**Cost to the viewer:** show state can be up to about five seconds old, against a poll that was already every five seconds. Chat is held for one second. If our server has a blip, viewers keep the last good answer for up to 30 seconds.

**Not yet proven:** that the CDN is in fact storing these on the deployed site. Check after deploy: open a show as a guest, look at the network tab, and the response header `x-vercel-cache` on `/api/viewer/show/...` should read `HIT` on most requests. A value of `MISS` every time means something is preventing it.

## What is left, in order

Each of these is a real limit below 100,000 viewers. None is fixed yet. They are in the order I would do them.

1. **A load test with a pass mark.** `docs/ARCHITECTURE.md` already asks for "the realistic bad night: one popular show, thousands joining in the same minute". Nothing in the repository runs it. Until one has, every number in this document is a design figure. Needs: a script, a staging show, and Korey's say-so to spend the staging database on it for an hour.
2. **Watch-time counting writes.** Each viewer sends a heartbeat every 15 seconds (`lib/metering.js`). At 100,000 viewers that is about 6,700 database inserts a second, each one a separate request. Fix: accept them in batches and write them in bulk, or move them to a queue. The viewer count on screen is also read from these rows with a cap of 2,000, so today it cannot show more than 2,000 viewers. Fix: count in the database, or take YouTube's own concurrent figure, which the architecture already plans to reconcile against.
3. **Reactions.** One request and one insert per tap, with a sign-in check on each. A hundred thousand people tapping is the heaviest write in the product. Fix: the app collects taps and sends a count every second or two; the server writes one row per batch.
4. **The sign-in check.** Every signed-in request asks Supabase "who is this token" over the network and then reads the whole profile row (`lib/viewerAuth.js`). That is two round trips before the route does anything. Fix: verify the token's signature locally, and read the profile only where a route needs it.
5. **Rate limiting.** `lib/rateLimit.js` keeps its counts in the memory of one server instance. With many instances each has its own count, so the limit is many times looser than written and resets whenever an instance restarts. Fix: a shared counter (the hosting platform's, or a small table).
6. **Chat as push, not poll.** With the cache, polling is affordable. A push channel would still be quicker to appear and cheaper. Worth doing after 1 to 5, not before.
7. **Database connections.** Server functions each open their own connection through the Supabase client. Confirm the project uses the pooled endpoint and size it from the load test, not from a guess.

8. **Viewers in the room (since 1 December).** With YouTube off, every viewer is a subscriber in the show's LiveKit room (`docs/DECISIONS.md`, 1 Dec). That is the quickest way to watch and it is right for hundreds. It is not the route to 100,000: the LiveKit plan sets the largest room and bills each viewer by the minute. The route for large audiences is HLS from the egress through a CDN, which is what the reserved `loudentify-llhls` delivery kind is for. It needs a storage bucket and puts viewers six to ten seconds behind. Build it before the first show expected to pass a thousand viewers.

## On the phone

1. **Fixed 1 December:** a playing backing track no longer makes every open screen redraw four times a second (`native/src/trackController.js`), and the microphone meter no longer redraws the whole audio settings screen ten times a second.
2. **Open:** most settings screens go "back" by opening a new copy of the previous screen, so screens pile up in memory over a long session. Recorded in `docs/DECISIONS.md` (1 December) and to be fixed during the walk through all 44 screens, where it can be checked by hand.
3. **Open:** the development app on an emulator is several times slower than the release app on a phone. Smoothness is judged on the release build on a real device, and that check belongs on the final device checklist.

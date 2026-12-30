# The launch checklist: 32 points before real users arrive

Checked 30 December 2026, at Korey's request, against the list "32 prompts before real users arrive". Website, phone app, database and release pipeline.

How to read it. **Yes** means the proof is at the file and line given. **Fixed** means it was missing or wrong on 30 December and is now done, in PR #141. **Part** means some of it holds and the rest is named. **No** means missing, with who has to act. Staging facts were read from Staging itself (Supabase's own advisors, read-only). After PR #141 the advisor no longer lists the 29 unindexed foreign keys or the duplicate index.

The rules that keep this true for every future piece are in `docs/CLAUDE.md` section 12 and are tested in `tests/launch-checklist.test.mjs`.

## The ones that need you or a decision

| What | Why it matters | Who |
|---|---|---|
| **The web framework is out of support for security fixes.** Next.js 14.2.35 is the last 14 release. The package audit lists 26 advisories against it, three of them critical, fixed only in 15.5 and later. | Several are about self-hosted servers and do not apply on Vercel. Some do. It is a major upgrade and touches every page and route, so it is its own piece with a full test show after it. | Claude builds it next, on your word. You run the test show. |
| **A copy of the backups somewhere else, and a tested restore** (points 27, 28). | Supabase Pro keeps daily backups. Nobody has ever restored one, and there is no copy outside Supabase. | You: say yes to a nightly encrypted copy and a monthly restore drill. It needs one new secret (a passphrase) that only you create. |
| **Leaked-password protection is off** in Supabase Auth (point 16). | Supabase can refuse passwords known from breaches. It is one switch. | You: Supabase, Authentication, Sign In / Providers, Password, turn on "Prevent use of leaked passwords". Staging and Production. |
| **Automatic roll back after a bad release** (point 29). | The promote workflow has no check after it releases. | Claude, when the promote workflow is rewritten for the first promotion. That already needs your yes. |
| **An alert when errors go up** (point 30). | An alert for when the site or database stops answering is written but only starts running at the first promotion (GitHub runs scheduled checks from `main` only). There is nothing that counts errors. | You: choose Vercel's own alerts (Pro plan) or an error service. |
| **Vercel is on the Hobby plan.** | Vercel's terms keep Hobby for personal, non-commercial use, and it has no alerts or log history. | You, before launch. |
| **Sign-in tokens on the phone are kept in ordinary app storage** (point 20). | The phone's secure store is the right place. Moving them needs a new install and care not to sign everybody out. | Claude, with the next phone build. |
| **Pictures are served at the size they were uploaded** (point 6). | Resizing costs money per picture on either Supabase or Vercel. | You: say which. Until then pictures are lazy-loaded, which is the larger half. |

## Speed

| # | Point | State | Proof, or what is missing |
|---|---|---|---|
| 1 | Cache what rarely changes | Yes | Public show data is cached at the edge and private data is marked private: `app/api/viewer/show/[id]/feed/route.js:22` and `:22`; comments `app/api/viewer/comments/route.js:42`; the home page `app/page.js:40`. Server database reads are never cached between users: `lib/freshFetch.js:22`. |
| 2 | No one-call-per-row pages | Yes | Lists load their people in one call: `lib/pipeline/groupSeats.js:89`; search runs its three reads together `app/api/viewer/search/route.js:43`. No route was found calling the database inside a loop over rows. |
| 3 | Indexes | Fixed | 29 foreign keys had no index (Supabase's advisor on Staging). All added: `supabase/migrations/20261230170000_launch_checklist.sql:33`. One pair of columns was indexed three times; the two extras are dropped, same file. **Left:** 61 row-level-security policies re-work out who is asking for every row. Correct, but slow at scale. Its own migration, next. |
| 4 | Lists in pages | Yes | Discover pages by 24: `lib/discoveryFeed.js:24`; an artist's shows are capped at 50 `app/api/artist/shows/route.js:29`; search at 20 `app/api/viewer/search/route.js:43`. |
| 5 | Lazy images | Fixed | Every uploaded picture (avatars, covers) now has `loading="lazy"`, inside a box of fixed size so nothing jumps: e.g. `components/viewer/Discover.jsx:125`, `app/viewer.css:74`. It was 0 of 24. |
| 6 | Smaller images | No | Pictures are served as uploaded. See the table above. |
| 7 | Less JavaScript | Part | Pages are split by route by the framework, and the icon library is trimmed: `next.config.js:54`. Not measured this round: the build cannot run where Claude works (it needs Google Fonts). To do with the framework upgrade, from the build's own size table. |

## Looks

| # | Point | State | Proof, or what is missing |
|---|---|---|---|
| 8 | Skeleton loaders | Yes | `components/viewer/States.jsx` `Skeleton`, used by 29 screens on the website and 21 on the phone. The new group show screens: `components/artist/GroupGuestScreen.jsx:59`. |
| 9 | Empty states | Yes | `Empty` with a title, a line and one button, on 26 screens: e.g. `components/artist/OwnerProfileScreen.jsx:65`. |
| 10 | Clear errors | Fixed | `ErrorState` on 22 screens. Two things were wrong: a signed-out person was told "Invalid or expired session", now "You are signed out. Sign in again to carry on." `lib/verifyArtistAuth.js:32`; and a request that never reached the server threw an error each screen had to catch, now it answers "We could not reach Loudentify. Check your connection and try again." on the website `lib/viewerApi.js:7` and the phone `native/src/api.js:8`. |
| 11 | Fits a phone | Yes | Measured in a browser on every page, no sideways scroll: `tests/e2e/site.e2e.mjs`; rule `docs/CLAUDE.md` section 6. |
| 12 | Thumb-size buttons | Yes | Measured, 44 by 44 or more: `tests/e2e/site.e2e.mjs:97`. |
| 13 | Readable text | Yes | Contrast of 4.5 to 1 measured: `tests/e2e/site.e2e.mjs:31`. |

## Security

| # | Point | State | Proof, or what is missing |
|---|---|---|---|
| 14 | Keys stay on the server | Yes | No secret is named in any file that runs in a browser or on the phone (tested). The service key is only read in `lib/supabaseAdmin.js:35`, a server-only file. What the browser is given is public by name (`NEXT_PUBLIC_`). No key has been found exposed, so none needs replacing. |
| 15 | Rate limits | Fixed | It was 23 of 95 routes, each counted in one server's memory. Now: a ceiling per address on every API route `middleware.js:29`; a ceiling per account on every signed-in route `lib/verifyArtistAuth.js:30`; and a limit every server shares, kept in the database, on the routes where a loop costs money or fills a table `lib/rateLimit.js:110` (booking, invites, the stage, checkout, cash-out, closing an account, artist search, upload links, pairing a camera). Pairing a camera by code had no limit and no sign-in at all. |
| 16 | Login protection | Part | Sign-in is Supabase Auth's, which limits tries itself. Our code adds no lock of its own, and cannot: the password never passes through our server. Leaked-password protection is off. See the table above. |
| 17 | Only your own data | Yes | Every route states who may call it, checked on each build: `scripts/route-auth-check.mjs`. Ownership is checked on the server per record: `lib/artistShow.js` (`loadOwnedShow`), `lib/pipeline/groupSeats.js:72`. Row-level security on every table, with permission tests: `supabase/tests/` (13 files). |
| 18 | Check all input | Fixed | **Found:** three searches pasted what a person typed into a database filter. On a local copy, typing `zzz%,created_at.gte.2000-01-01` returned every artist: the searcher could add conditions of their own and test private columns. **Fixed:** `lib/safeFilter.js:33`, used at `app/api/artists/search/route.js:66`, `app/api/viewer/search/route.js:43`, `lib/discoveryFeed.js:209`. A test now fails any filter built from typed text. No SQL is built from text anywhere; booking is validated on the server `lib/schedule.js`. Seven database functions are pinned to their schemas, and two that are only ever run by triggers can no longer be called from a browser. |
| 19 | Safe packages | Part | Audit run. Fixed without a major upgrade: nanoid, source-map-js. Left: the web framework (see the table above) and, on the phone, Expo's router and others that need Expo's next major. |
| 20 | HTTPS and cookies | Fixed | Vercel redirects http to https. Added on every response: HTTPS-only for two years, no framing by other sites, no content-type guessing, camera and microphone for us only: `next.config.js:41`. There are no login cookies: the session is held by Supabase's client, in the browser's storage on the website and in app storage on the phone (see the table above for the phone). |

## Scale

| # | Point | State | Proof, or what is missing |
|---|---|---|---|
| 21 | Job queue | Yes, for today | The app sends no email of its own (Supabase Auth sends sign-in mail) and builds no reports. The heavy work, recording and composing a show, runs on LiveKit's servers and reports back by webhook, which is retried: `app/api/egress/webhook/route.js`. When the app first sends its own mail or builds a report, it needs a queue. Written into the rules. |
| 22 | Works on two servers | Yes | Vercel runs many copies at once already. Nothing a show depends on is kept in one copy's memory: the programme is in the database `lib/program.js`, and the two in-memory counters are nets by design `lib/rateLimit.js:1`. |
| 23 | Files in storage | Yes | Tracks, clips, covers and recordings go straight from the device to object storage by signed link: `app/api/tracks/upload-url/route.js`, `app/api/broll/upload-url/route.js`; recordings `lib/pipeline/recorderStorage.js`. |
| 24 | Database pool | Yes | The app never opens a database connection. Every call goes through Supabase's API, which pools them. |
| 25 | No double payment | Yes | Our own key and the provider's: `lib/paymentProvider.js:108`; spending tokens requires one `app/api/wallet/spend/route.js:60`; webhooks are recorded once `app/api/wallet/webhook/route.js`. |
| 26 | Timeouts and retries | Fixed | No server call had a time limit except three. Now every call to the database and storage has one `lib/freshFetch.js:36`, and so do the payment provider `lib/paymentProvider.js:101`, YouTube `lib/youtube/api.js:88`. The website's and the phone's own requests give up after 20 seconds. One exception: the waiting-list route's sign-up check has none, because that file is the live site's own, kept byte for byte. Retries stay where a second try is safe: YouTube marks which errors can be retried, and the payment call carries its idempotency key. |

## Trust

| # | Point | State | Proof, or what is missing |
|---|---|---|---|
| 27 | Daily backups | Part | Supabase's Pro plan (on since 24 Dec) takes a daily backup. No copy is kept anywhere else. See the table above. |
| 28 | Test a restore | No | Never done. See the table above. |
| 29 | Automatic roll back | No | `.github/workflows/promote.yml:28` says so itself. See the table above. |
| 30 | Error alerts | Part | Written, **not running yet**: `.github/workflows/watch.yml` asks the health check every 15 minutes and opens an issue, which emails you, when the site or its database stops answering, and closes it when they are back. GitHub only runs a scheduled workflow from the default branch, which is `main`, and this file is on `staging`. It starts at the first promotion. Nothing counts errors yet. No password, token or key is written to a log (searched; the health check logs only that the database did not answer). |
| 31 | Health check | Fixed | `app/api/health/route.js`: `/api/health` answers ok or not for the site and for the database, in three seconds, and says nothing about why. |
| 32 | Delete my data | Yes | Export `app/api/account/export/route.js` and close `app/api/account/close/route.js`, both on the account page `components/AccountDataControls.jsx:92`; the privacy page `app/privacy/page.js`. |

## The phone app, where it differs

- Keys (14): only the two public Supabase values and the API address are in the build. Yes.
- Requests (26, 10): one helper, now with a 20 second limit and a plain answer when offline. Fixed.
- Session storage (20): ordinary app storage. See the table above.
- Lists (4): most lists are short and server-capped; only one screen uses a recycling list. Fine at today's sizes; a list that can grow past a screen or two must page.
- Packages (19): 24 advisories, most in build tools that never ship in the app; the ones that ship need Expo's next major version.

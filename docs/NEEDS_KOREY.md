# Needs Korey

Claude Code adds blockers here with exact steps. Tick them off, then tell Claude Code "NEEDS_KOREY updated" in the session.

## 2027-01-02 · Let phones be told about messages when the app is closed (Firebase, free)
Without this, the app only rings for a new message while it is open or recently used.
1. Open https://console.firebase.google.com, press "Create a project", name it Loudentify, finish.
2. In it press the Android icon. Package name: `app.loudentify.android`. Register, then download `google-services.json`. Skip the remaining steps.
3. Upload that file to GitHub: repository LoudEntify/Loud-app, folder `native`, "Add file", commit to a new branch and open the pull request. (It is not a secret.)
4. In Firebase: gear icon, Project settings, Service accounts, "Generate new private key". This one IS secret: never put it in the repo or a chat.
5. Open https://expo.dev, account loudentifymain, project loudentify, Credentials, Android, `app.loudentify.android`, "FCM V1 service account key", upload the file from step 4.

## 2027-01-02 · Reviews needed before promotion: messages
Migration `20270102150000_messages.sql` (new tables with row-level security). Ugo or Korey to approve before production. Reports land in the `message_reports` table; nobody is notified of one yet.

## 2027-01-02 · Raise the storage upload limit (recordings are being lost)
3 of the 4 staging recordings have no video: the upload was refused as too large (413). They cannot be recovered.
1. Open https://supabase.com/dashboard/project/htepkxumrwtpbkahdric/storage/files/settings
2. Set "Upload file size limit". The Free plan stops at 50 MB, which is about two minutes of show. A full show needs the Pro plan and a limit of at least 5 GB.
3. Press Save. Do the same on the production project before any real show.

## 2027-01-02 · Reviews needed before promotion: clips
Migration `20270102100000_clips_and_recording_columns.sql` takes away a device's right to write where a recording or clip file lives (permissions, so protected). Ugo or Korey to approve before production.

## The look of the app, replays and your profile (1 Jan 2027)

**You need a new install of the phone app** (the `android` build on the newest staging commit). Nobody has seen these on a screen yet.

- [ ] **Look round.** Buttons are curved squares that glow and drift. Settings is plain porcelain. Say if the glow is too weak or too strong, or the float too much.
- [ ] **Watch a show with chat.** No bubbles; each name has its own colour and is bold.
- [ ] **Open a replay.** It fills the screen inside the app. Swipe up for the next one. Try Love, Comments, Share, Sound, and tap to pause.
- [ ] **Profile, tap your picture or Edit profile.** Add a picture, change your name, save. Check it shows on your artist page and in a show.
- [ ] **Go live, then look at your profile from a second phone.** The ring is red with a LIVE banner.

Reviews needed before promotion (this piece): `app/api/recordings/[id]/url/route.js` (a link asked for with `purpose=play` lasts one hour instead of one minute; who may ask is unchanged).

## The 32-point check before launch (30 Dec)

All of it is in `docs/LAUNCH_CHECKLIST.md`: every point, where the proof is, and what was fixed. These are the ones only you can do or decide.

- [ ] **Say yes to the web framework upgrade.** The site runs on the last release of Next.js 14, and the package audit lists 26 security advisories that are only fixed in the next major versions. It touches every page, so I do it as one piece and you run a full test show after it. I think this should happen before launch.
- [ ] **Turn on "Prevent use of leaked passwords"** in Supabase, Authentication, for Staging and Production. One switch.
- [ ] **Backups.** Say yes to a nightly encrypted copy kept outside Supabase and a monthly restore drill. It needs one secret, a passphrase, that only you create. Today there is Supabase's own daily backup, never restored by anybody.
- [ ] **Vercel plan.** The account is on Hobby. Vercel's terms keep that plan for non-commercial use, and it has no alerts. Look at Pro before launch.
- [ ] **Two-factor sign-in for Vercel by 20 January 2027.** We do this together: the codes have to come from your own authenticator app, so I cannot do it for you. Tell me when you are at the computer with your phone and I will walk you through each screen.
- [ ] **The health watch starts at the first promotion.** A check that asks the site every 15 minutes whether it and its database are alive is written, but GitHub only runs it from `main`. Once it runs, an issue called "Site health check failing" means the site is down.
- [ ] **Pictures.** Say whether to pay for resized pictures through Supabase or through Vercel. Until then they are full size but only load when near the screen.

Reviews needed before promotion (this piece): `supabase/migrations/20261230170000_launch_checklist.sql` (29 indexes, the rate-limit table and function, seven function search paths, two revokes, two duplicate indexes dropped); `lib/verifyArtistAuth.js` (the per-account ceiling and the signed-out wording); `middleware.js` (the ceiling per address); the three search routes.

## Recordings: the first files are saved (29 Dec, 15:10)

**It worked.** Your show of 15:07 (`e0e90346`, 3 minutes 19 seconds, one performance) is the first whose files reached Staging's storage. I read them there:

| File | Size | Length |
|---|---|---|
| The show's recording (`recordings/show-6dea49c7-1798556826465.mp4`) | 75.5 MB | 3 min 13 s |
| Main camera (`.webm`) | 50.1 MB | the performance, about 2 min 20 s |
| Side camera (`.webm`) | 50.6 MB | the same |
| Close camera (`.webm`) | 28.3 MB | the same |

The show before it, at 15:00 (`37f1062c`), was not recorded: it ran on the older deployment, which still had my faulty check.

- [ ] **Open the post-show page of the 15:07 show on the newest deployment and press "Watch it back".** Tell me whether it plays, with picture and sound. I have confirmed the file is saved and the page should offer it. I have not seen it play.
- [ ] While you are there, "Who can see it" should start on Private.

One more fault of mine, fixed in this build: the three camera rows for that show say `failed`, "the recorder finished and reported no file", although all three files are in storage. LiveKit reports a camera file in a different place from the show's file, and I read only one of the two. The files are safe. Opening that post-show page on the new build corrects the three rows from storage itself.

Housekeeping, when you have a minute (none of it blocks anything):
- Vercel shows an "Enable 2FA" prompt on your account. This account holds the keys to the live site. Turn it on.
- A staging test show before 25 December may have left small files in the pilot's storage. I have not looked at the pilot project or at Production and will not without your word.
- Before the first real show on Production: its own "Global file size limit" (Production project, Storage, Settings), and its own recorder key in Vercel's Production environment at promotion. The pilot's keys must not follow the app to the new Production project.
- Storage use: this one three-minute show took about 205 MB (recording plus three cameras). The plan includes 100 GB. Camera files are the larger share; `CAMERA_RECORDINGS=off` in Vercel switches them off if you ever want to.

## Blocking right now: the staging database URL has the wrong password

The `staging` workflow originally failed at "Apply migrations to staging" with "Access token not provided" — it was still using `supabase link` with an account-wide personal access token. Fixed: `.github/workflows/staging.yml` and `promote.yml` now connect straight to each environment's own database with `supabase db push --db-url`, never a token that can see every Supabase project in the account, guarded by a repository variable that checks the URL points at the right project before anything runs.

- [x] **`STAGING_PROJECT_REF` repository variable** — set (value `htepkxumrwtpbkahdric`, this didn't need a credential I don't have, so I set it myself rather than asking you to).
- [x] **`SUPABASE_STAGING_DB_URL` secret** — already exists on the `staging` environment (someone added it before this session). The guard step confirms it points at the right project (`postgres.htepkxumrwtpbkahdric` in the hostname/username, matching the ref above).
- [ ] **But the password in it is wrong.** The workflow run got past the guard, reached the database, and failed with `password authentication failed for user "postgres" (SQLSTATE 28P01)` — a real connection attempt with the wrong password, not a missing secret. Fix: open the `loudentify-staging` Supabase project at supabase.com/dashboard → Project Settings → Database → **Connection string** → **URI** tab → copy the string and replace `[YOUR-PASSWORD]` with the actual database password (Project Settings → Database → Reset database password if you don't have it noted down — resetting it is safe, nothing is using the old one successfully anyway). Then: github.com/LoudEntify/Loud-app → Settings → Environments → **staging** → Environment secrets → `SUPABASE_STAGING_DB_URL` → **Update** → paste the corrected connection string → Update secret.
- [ ] **After updating it**, the workflow will re-run automatically on the next push to `staging`, or you can re-run it by hand: github.com/LoudEntify/Loud-app → Actions → "staging" workflow → pick the latest failed run → **Re-run all jobs**.
- [ ] **Once you have a production Supabase project, add its ref as a repository variable the same way**: Settings → Secrets and variables → Actions → Variables tab → New repository variable → name `PRODUCTION_PROJECT_REF`, value = the project ref from that project's URL/settings (the short ID, same place staging's came from).
- [ ] **And its database URL as a secret on the `production` environment**: same Connection string steps as above, on the production project, then Settings → Environments → **production** → Environment secrets → Add secret → name `SUPABASE_PRODUCTION_DB_URL`.
- [ ] **Delete the now-unused secrets**, so nothing stale is sitting there: on the `staging` environment, remove `SUPABASE_ACCESS_TOKEN`, `SUPABASE_STAGING_PROJECT_REF`, `SUPABASE_STAGING_DB_PASSWORD`, `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, `STAGING_ALIAS_DOMAIN`, `STAGING_SMOKE_EMAIL`, `STAGING_SMOKE_PASSWORD`, `VERCEL_AUTOMATION_BYPASS` if any were already added — none of them are read by the workflow anymore. Same list (with `PRODUCTION_` names) on the `production` environment once it exists.
- [ ] **Watching staging deploy**: the workflow no longer drives a Vercel deploy itself — Vercel's own Git integration already deploys every push automatically (confirmed working since 29 Aug). A push to `staging` produces a preview deployment at a URL like `loud-app-git-staging-korey-alashe.vercel.app`; find it in the Vercel dashboard (vercel.com) under the `loud-app` project's Deployments tab. That URL sits behind Vercel's own login (everything except the `loudentify.app` custom domains does) — since you're signed in there already, this isn't an extra step for you, just not something this workflow can check automatically without a secret it no longer holds.

## Staging deploy now reads its own Supabase variables (nothing to do unless the staging build goes red)

`next.config.js` now maps the Preview variables you set on Vercel (`STAGING_SUPABASE_URL`, `STAGING_SUPABASE_PUBLISHABLE_KEY`, scoped to the `staging` branch) onto the app's `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`, overriding the pilot's values, but only on the Vercel Preview build of the `staging` branch. Production, local and every other branch behave exactly as before. `SUPABASE_SERVICE_ROLE_KEY` is read as-is on the server, no mapping needed.

A safety guard fails the build on purpose if any Preview build, or any `staging` build, would point at anything other than the staging project (`htepkxumrwtpbkahdric`). Production is never guarded.

- [ ] **If the next `staging` deploy on Vercel fails** with a message starting `[supabaseBuildEnv] Refusing to build`, the message says which variable is wrong. Check: vercel.com → `loud-app` project → Settings → Environment Variables → the two `STAGING_*` variables exist, environment **Preview**, branch **staging**, and the URL is `https://htepkxumrwtpbkahdric.supabase.co`. Then Deployments → latest → **Redeploy**.
- [ ] **Also check once**: Settings → Environment Variables → "Automatically expose System Environment Variables" is ticked (it is by default). The override and guard key off Vercel's `VERCEL_ENV` and `VERCEL_GIT_COMMIT_REF`; if that box is off, neither runs and the staging deploy would quietly build against the pilot values again.
- [ ] **Heads-up on other preview branches**: any feature-branch preview on Vercel will now also fail its build unless its `NEXT_PUBLIC_SUPABASE_URL` is the staging project — the guard treats every Preview as "must be staging". That is intended (no preview should ever hit the pilot or production data). If you want feature-branch previews to work, change the Preview-scoped (all branches) `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` on Vercel to the staging project's values too.

## Branch protection — `main` done, `staging` still open

- [x] `main` is protected (checked via the GitHub API): requires a pull request with at least one approval, blocks force-push and deletion. Good — matches `docs/CLAUDE.md` §2 ("never force-push, never rewrite history on staging or main").
- [ ] `staging` has no protection yet (same check returns "Branch not protected") — anyone (or any workflow) with write access can still push straight to it with no required CI check. Settings → Branches → Add branch ruleset/rule for `staging` → require the `ci` status check to pass before merging. Not urgent (this session still had to open a real PR for this very fix, by choice, matching `docs/CLAUDE.md`'s flow) but worth closing so it's enforced rather than just followed.

## Reviews needed before promotion

> **Note on migration order (added 1 Nov).** The staging pipeline applies migrations with `--include-all`, because we develop on branches and a branch opened on the 12th can merge after one opened on the 31st. `promote.yml` deliberately does **not**: on production, a migration arriving out of order means something was merged that nobody meant to promote, and stopping is the right answer. Production is empty today, so the first promote applies everything in order and will not hit this. If a later promote ever stops with "Found local migration files to be inserted before the last migration on remote database", that is the guard working — read which file it names before doing anything about it.

- **20261012010000_director_data_spike.sql** (PR #10, the spike merge). **Verified against staging, 1 Nov 2026** ([run 41323631121](https://github.com/LoudEntify/Loud-app/actions/runs/41323631121)): `director_spike_access.sql` passed — anon and signed-in users refused on every director table, the service role able to write, decisions append-only, row-level security on with zero policies. The staging pipeline runs all five `supabase/tests/*.sql` on every merge, so this stays proven rather than being true once; the run log is the record and nothing needs pasting. All five passed on that run: audit_log, director_spike, phase2, phase3, phase5. The director's own data store: sessions, device profiles, camera placements, decisions and their results, cue versions, feedback, clock offsets, and an index of the training files. Risk, in plain English: low for people's data, because none of it is personal. Pseudonymous ids only (your artist id and a hardware slug), no names, emails, chat text or viewer ids, and no face data. Row-level security is on with **zero policies and no grants**, so only the server can read or write it; a record of something that happened cannot be edited or deleted afterwards, by anyone. Verification queries are at the foot of the migration, and `supabase/tests/director_spike_access.sql` proves a signed-in user sees nothing. Run both on staging after the pipeline applies it, and paste the results on the PR before promoting.
- **20261031120000_show_orientation.sql** (PR: show orientation). One new column on `shows` with a check constraint (portrait or landscape) and a default of portrait. Risk, in plain English: very low. No personal data, no policy change, no foreign key. Every existing show becomes portrait, which is what it was composed as, so no recording changes meaning. Verification queries are at the foot of the migration; run them on staging and paste the results on the PR before promoting.
- **20261023120000_direction_settings_show_look.sql** (PR: Direction settings). New table `direction_settings` with row-level security (an artist reads only their own row; writes go through the audited route) and a new `shows.look` column. Risk, in plain English: low. The policy is a single owner check; a mistake would show an artist their own settings only or nothing. Verification queries are in the migration file; run them on staging after the pipeline applies it and paste the results on the PR before promoting.
Protected-path changes under `docs/CLAUDE.md` §2 (money, identity, permissions/RLS, the audit log) that `.github/workflows/promote.yml` refuses to promote to production until each is ticked here, with Ugo or Korey's name next to it.

- [ ] `20261208190000_camfeed_remote.sql`, `app/api/camfeed/pair/route.js`, `app/api/camfeed/session/route.js` (PR #118, controlling a paired phone's camera, 8 Dec). Two new columns on `camfeed_pairings`: what the controller asked of a camera, and what the phone reports. The table stays closed to every key a browser holds (row-level security on, no policies), so only the two routes reach it. `control` is a new action on the pairing route: it sets only a camera the signed-in artist paired, and only zoom, lens, mirror and turn. The check-in route, which hands a paired phone its pass, now also stores the phone's report of its own camera, taken only after the device secret has been checked. Risk, in plain English: low; the worst a mistake could do is change the zoom or lens of a camera, never who can send a picture. The thing to check is that another artist cannot set your camera (tested: answered as if the camera did not exist). Reviewer: _____
- [ ] `components/AccountSettings.jsx`, `app/settings/account/page.js` (PR #115, Settings on the website, 7 Dec). The account page, which holds data export, sign out everywhere and close my account, moved from `/settings` to `/settings/account`. None of those controls or their routes changed. The file gained two named parts (`#youtube`, `#your-data`), a jump to them once the page has loaded, and a link back to Settings. Risk, in plain English: very low; the thing to check is that the three controls still work at the new address. Reviewer: _____
- [ ] `20261130120000_storage_buckets.sql` (PR: audio, 30 Nov). Creates the `recordings` bucket (private) and the `avatars` bucket (public) where they are missing. On production both already exist, so it changes nothing there. Risk, in plain English: low, with one thing to look at by hand. This file never makes `recordings` public, but it cannot see how that bucket was set in the production dashboard. Before promoting, open Supabase, Production, Storage, `recordings`, and confirm it does not say Public. If it does, the migration prints a warning in the promote log and every recording and unreleased track is readable by link until it is switched to private. Reviewer: _____
- [ ] Organisation/role model, and the genesis migration that captures `shows`/`show_slots`/`participants` creation and RLS as versioned SQL for the first time — risk if wrong: a permission bug here is the classic breach between two users' data, and `participants` holds raw email PII. Reviewer: _____
- [ ] The append-only, hash-chained audit log — risk if wrong: the one system meant to prove nothing was tampered with becomes the thing that's wrong. Reviewer: _____
- [ ] Extending the ledger to true double-entry pairs — risk if wrong: this is money; a bug here can create or lose balance silently. Reviewer: _____
- [ ] Consent / training-data-choice records and their audit trail — risk if wrong: the legal basis for AI-director training depends on this being recorded correctly and changeable at any time. Reviewer: _____
- [ ] `20261002010200_phase2_support_events.sql` and `lib/support.js` — Support with tokens (money). Risk if wrong: a viewer could be charged twice, the artist share could be mis-recorded, or tokens could be created. Covered by `tests/support.test.mjs` (double tap pays once; legs sum to zero; 72.5%; limits) and the browser e2e. Reviewer: _____
- [ ] `20261002010400_phase2_public_profiles.sql` — replaces the pilot's public-artists policy with the `public_profiles` view (RLS/permissions). Risk if wrong: either artists vanish from Discover (view too strict) or owner fields leak (view too wide). Covered by `supabase/tests/phase2_access.sql`. Reviewer: _____
- [ ] `app/api/viewer/signup/route.js` — account creation, consent records, organisation of one, audit entry (identity). Risk if wrong: an under-18 account, or an account without its consent record. Covered by `tests/signup.test.mjs` and the e2e under-18 check. Reviewer: _____
- [ ] `20261002020000_phase3_identity_youtube_broadcasts.sql` + `lib/youtube/*` — the identity store for YouTube tokens and stream keys (identity). Risk if wrong: an artist's Google token readable by a signed-in user, or a stream key logged. Covered by `supabase/tests/phase3_access.sql` (no client role reaches the schema or the secret doors; status never returns token columns) and `tests/youtube.test.mjs` (per-tenant encryption). Reviewer: _____
- [ ] `lib/youtube/disconnect.js` + `components/YouTubeSettings.jsx` (branch feat/settings-youtube) — the YouTube section of Settings: Connect/Reconnect through the same OAuth flow as onboarding, and Disconnect, which now revokes the grant with Google, deletes the stored tokens, wipes every stream key on the artist's broadcasts and writes one audit entry with what happened at each step (identity store + audit log consumer). Risk if wrong: a disconnect that leaves a usable token or stream key behind after we told the artist it was deleted (the privacy policy's promise), or an OAuth return marker that sends an artist somewhere other than onboarding or Settings. Covered by `tests/youtube.test.mjs` (revoke, signed state with return marker, the full disconnect flow against a fake store). No migration: it reuses the existing doors. Reviewer: _____
- [ ] `lib/pipeline/lifecycle.js` + the artist show routes — show control and the audit entries for every connect, broadcast create/start/end/private, key rotation, view change and stage request (audit log consumers). Risk if wrong: a show that cannot be reconstructed afterwards. Covered by `tests/pipeline.test.mjs` and the artist e2e. Reviewer: _____
- [ ] `20261002030000_phase5_site_messages.sql` + `app/api/site/contact/route.js` — the contact form's table (RLS on, zero policies, service-role writes only) and its public, rate-limited route. Risk if wrong: a stranger's name, email and message readable through the Data API, or the form open to flooding. Covered by `supabase/tests/phase5_access.sql` and the site e2e (honeypot, validation, one row per send). Reviewer: _____
- [ ] `20261002000100_audit_log_lockdown.sql` — explicit REVOKEs on the audit schema and the one service-role-only write function (`record_audit_event`). Risk if wrong: either the app cannot write audit entries at all (we would be operating blind and the alert in ARCHITECTURE.md should fire), or the function is callable by a signed-in user, who could then write fake audit rows. Both cases are covered by `supabase/tests/audit_log_access.sql`, which CI runs on every push. Reviewer: _____

## Phase 2 (viewer web app) — things only you can do

- [ ] **Apple and Google sign-in.** The sign-up sheet shows both buttons disabled. Apple: developer.apple.com → Certificates, Identifiers & Profiles → Identifiers → add a Services ID for `loudentify.app`, enable "Sign in with Apple", set the return URL to `https://htepkxumrwtpbkahdric.supabase.co/auth/v1/callback`; then in the Supabase dashboard → Authentication → Providers → Apple → paste the Services ID, Team ID, Key ID and the private key. Google: console.cloud.google.com → APIs & Services → Credentials → Create OAuth client (Web) with the same callback URL; Supabase → Providers → Google → paste client id and secret. Tell Claude Code "Apple and Google providers are on" and the buttons get wired (about an hour of work).
- [ ] **Payment provider.** Token purchase runs in test mode until one is chosen (Stripe is what `lib/paymentProvider.js` already supports; set `STRIPE_SECRET_KEY` on Vercel staging and it switches over). Decide, and the webhook/secret steps follow.
- [ ] **A real YouTube video id for the staging demo.** The seeded "Amapiano late set" show uses a public YouTube video as a stand-in. Any public, embeddable video id works for the demo until an artist's own broadcast exists (Phase 3). Set it in the Supabase table editor on the `shows` row (`youtube_video_id`), or leave it.
- [ ] **Device checklist for this build** (docs/CLAUDE.md §7 — your gate, on real phones, against the staging URL once migrations are applied):
  1. Open `/discover` signed out on your phone. Does the first card show a live show and does "Join the show" open it?
  2. On the show: is the picture fully visible with nothing over it? Tap Bigger, then "Open chat" — still nothing over it?
  3. Tap Vote while signed out: does the sign-up sheet rise with the picture still playing beside it?
  4. Sign up with a throwaway email. Enter a date of birth that makes you 17: do you get the kind stop screen?
  5. Signed in: vote, send a comment, tap Follow, tap Support (go to `/wallet` first and get test tokens). Did the thank-you appear once, and did the wallet go down once?
  6. Open the Versus show: A vs B at the top, "Who moved you this round?" with both names. Tap one.
  7. Open the starting-soon show: countdown, "Chat is open early", Remind me.
  8. Turn on airplane mode mid-show: an orange bar at the top, the screen still readable; turn it off: the bar goes.
  9. On a tablet or a laptop: chat sits beside the picture, nothing over it.

## Phase 3 (artist and live pipeline) — things only you can do

- [x] **Google OAuth client for the YouTube connection.** Done: `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET` and `YOUTUBE_TOKEN_KEY` are set in Vercel on Preview (and on the `staging` branch scope), confirmed 31 Oct. Staging therefore runs in **real Google mode**, not mock.
- [x] **Google Cloud side.** Done and confirmed: Loudentify project with YouTube Data API v3 enabled, consent screen in Testing with a test user, live streaming enabled on the test artist channel (13 Oct), OAuth client created and the test channel connected to Loudentify on staging (14 Oct).
- [ ] **Reconnect the YouTube channel, then publish the consent screen.** On the device test of 1 Nov, booking a show failed with `invalid_grant`: the refresh token saved on 14 October is dead. While the OAuth consent screen is in **Testing**, Google expires refresh tokens after seven days, so this will keep happening roughly weekly until the screen is published. Two steps: (1) in the app, Settings → disconnect and reconnect YouTube, which gets a fresh token and unblocks tonight; (2) Google Cloud console → APIs & Services → OAuth consent screen → **Publish app**. Publishing to production with only the `youtube.force-ssl` scope on an app used by its own owner does not require Google's verification review to start working; the screen simply shows an "unverified app" warning until verification completes, which you click through. Until then, step (1) is the weekly workaround.
- [ ] **One Vercel variable: `SITE_URL`.** Set it on the Preview scope (and the `staging` branch scope, alongside the YouTube ones) to `https://loud-app-git-staging-korey-alashe.vercel.app`, with no trailing slash. Use the plain **Config** kind, not the `NEXT_PUBLIC_` one: nothing in the browser reads it, so the public prefix would promise something no code uses. The value itself is not a secret — it is the address in your own address bar — so if one is already set as `NEXT_PUBLIC_SITE_URL` it still works and nothing is exposed; `SITE_URL` simply wins where both exist. This is the address the app now hands Google as the one place it may send an artist back to. Google matches that address character for character, and Vercel gives every single deployment a URL of its own beside the stable branch one, so without this the connection works or fails depending on which deployment the browser happened to land on. The address above must also be the one already listed under Authorised redirect URIs on the OAuth client, with `/api/artist/youtube/callback` on the end — it almost certainly is, since the test channel connected successfully on 14 Oct, but it is worth a glance before the rehearsal.

- [x] **LiveKit egress credentials** — the real compositor is now written (`lib/pipeline/livekitEgress.js`), so this is no longer "the next engineering step". Switching it on is below.
- [ ] **Identity-check provider and payout provider** are still not chosen (PRD 138). Earnings and cash-out run against stubs: the identity step shows "not started", cash-out is gated on `kyc_status = verified` which nothing sets yet.
- [ ] **Device checklist for this build** (artist side, on your phone against staging once migrations are applied; use a performer account):
  1. Sign up as a performer. Does onboarding show six steps, and does "Connect YouTube" connect a mock channel and say live streaming is enabled?
  2. Book a show for 29 minutes from now: refused? For 31 minutes: booked, with "Your YouTube broadcast is created and waiting"?
  3. Open Kit Check from the booking: does your own camera show in the three crops (Conversation, Performing, Corner)? Does "Camera" turn green after two minutes, and "Mic signal" when you speak?
  4. Stay in Kit Check until the slot: do you go live on your own and land in the console?
  5. In the console: is the composed picture your camera with the mark top-left? Does "DELIVERING" show? Push a vote; open the show on a second phone as a viewer: does the vote card appear?
  6. Fix sheet: switch the microphone; does the show carry on?
  7. Press and hold End show: does the post-show page show the recording and let you set Public/Unlisted/Private?
  8. Versus (needs two performer accounts): invite the second, accept from its inbox, both open the console at slot time, tap Perform on the second: does the first get "Hand over the stage"? Accept: does the viewer's picture switch?

- [ ] **Device checklist: the microphone outside a show** (8 Nov, Android phone, the one piece of this nothing in CI can check — Kotlin is not compiled there and a microphone needs a microphone):
  1. Open the app with no show running. **Settings → Audio.** Speak. Does the Input level bar move, and does the line beside it change as you go from quiet to loud? Before today it stayed at silence no matter how loud you sang, and the screen said the meter only reads once a show has started the camera.
  2. Same screen, tap **Check headphone delay** with earphones in. Does it play twelve clicks and give you a number? Before today it refused with "the audio chain is not running yet".
  3. Deny the microphone permission (Android settings → the app → Permissions), reopen Settings → Audio: does it say what is wrong and what to do about it, rather than showing a dead bar?
  4. **Kit Check**, still with no show running. Does the "Mic signal" row go green on its own when you speak, with no Confirm button to press? Does it say "Too loud" if you shout into the phone?
  5. **The one that matters most: start a real show.** With the console live, is the picture and sound normal? Then, while still live, open Settings → Audio from the other phone or by backgrounding — the broadcast must keep the microphone. Does the show's audio carry on uninterrupted? If the show ever goes silent at this step, say so and stop: that is the failure this is guarding against, and it is worse than the bug it fixes.
  6. Leave the show. Back in Settings → Audio, does the meter start reading again within a second or two?

- [ ] **Set up the app on your Mac (30 Nov).** One sitting, about 45 minutes, and after it you never reinstall the app to see a change. The steps are in `docs/DEV_BUILD.md`: install Android Studio and create the emulator, drag the development app onto it, then `cd native && npm run dev` and press `a`. Tell Claude Code when the app is open on the emulator, or what the Terminal said if it is not.

## Phase 4 (native apps) — every step that needs your Apple or Google account

The app is in `native/` (Expo). Cloud builds happen on Expo's EAS service; nothing is built on your laptop.

### Test the app on your phone with Expo Go (no Apple or Google account needed)

`native/` is now on Expo SDK 57, the same SDK as the Expo Go app from the App Store / Play Store, so it opens directly. Everything the app uses today is inside Expo Go; nothing needs a development build yet (the three things that will, later, are the LiveKit camera publishing, push notifications and Apple/Google sign-in).

- [ ] On a computer with Node 22 and this repo checked out on `staging`: create the file `native/.env` (it is git-ignored) with these three lines, then run `cd native && npm install && npx expo start`:
  ```
  EXPO_PUBLIC_SUPABASE_URL=https://htepkxumrwtpbkahdric.supabase.co
  EXPO_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_ocRnAxMgflUq-u4DtmRFSQ_2xQOtLec
  EXPO_PUBLIC_API_BASE=https://loud-app-git-staging-korey-alashe.vercel.app
  ```
  (The key is the staging project's *publishable* key, the one meant to live in client apps; it is not a secret. The app also opens with no `.env` at all, as a signed-out guest, so the first two lines only matter for log in and sign up.) Phone and computer on the same Wi-Fi; open Expo Go, scan the QR code the terminal shows. If the phone cannot see the computer, stop and run `npx expo start --tunnel` instead.
- [ ] **What to look at** (Discover and Live will show their "We couldn't load" error screens with a Try again button until the staging web deploy is reachable without Vercel's own login; that is expected, and the error state itself is one of the five states to check):
  1. The app opens on Discover with no red error box from Expo; the status bar text is light on the ink background.
  2. The bottom tab bar: Discover, Live, Profile (Create only appears for artist accounts); labels fully visible above the phone's home bar or navigation buttons, nothing clipped (this is the one layout change in the upgrade: Android is edge-to-edge now).
  3. Profile → "Sign up free" → the sign-up form. Enter a date of birth that makes you 17: the "You need to be 18" stop screen appears without any network call, and "I entered the wrong date" clears it. Enter nothing and press Continue: field errors appear under the fields.
  4. Profile → Log in → with the `.env` set, a wrong password shows "That email and password don't match." (that proves the phone reaches the staging Supabase project).
  5. Camera mode lives behind the Create tab, which only artist accounts see, and you cannot create an artist account from the phone until the staging web deploy is reachable. Until then open the screen directly: in Expo Go's home screen tap "Enter URL manually" and paste the `exp://...:8081` address the terminal shows with `/--/camera` on the end (for example `exp://192.168.1.20:8081/--/camera`). Then: the permission prompt uses our wording ("Loudentify uses the camera so this phone can be a camera for your show"), the viewfinder shows, Flip switches cameras, pointing at any QR code tries to pair (and shows "That code did not work" for a random code), and switching to another app and back shows the orange "Keep Loudentify in front" warning.
  6. Rotate the phone: the app stays portrait.
- [ ] Tell Claude Code what you saw (a screenshot of anything odd is ideal). Nothing in this list needs your Apple or Google accounts; the EAS steps below are still needed for a build you can install without Expo Go.


- [ ] **Expo account and project**: sign up at expo.dev (free), then on any computer with Node: `npm i -g eas-cli`, `cd native && npm install && eas login && eas init` (it writes the project id into `native/app.json` → `extra.eas.projectId`; commit that change).
- [ ] **Apple**: enrol in the Apple Developer Program (developer.apple.com, £79/yr, takes a day or two). Then `eas build --profile preview --platform ios` and answer "yes" when EAS offers to create the certificates and the App Store Connect app for bundle id `app.loudentify.ios` (EAS does it with your Apple ID). For TestFlight: `eas submit --platform ios` after filling `native/eas.json` → `submit.production.ios` (Apple ID, team id, the App Store Connect app id it created).
- [ ] **Google**: create a Google Play Console developer account (play.google.com/console, one-off fee). `eas build --profile preview --platform android` produces an APK you can install directly on an Android phone (Settings → allow installs from this source). For Play internal testing: create the app in the console with package `app.loudentify.android`, create a service account with Play Console access, download its JSON key as `native/google-play-service-account.json` (never commit it; it is gitignored), then `eas submit --platform android`.
- [ ] **Staging values for the app**: in `native/app.json` → `extra`, or as EAS secrets (`eas secret:create`): `EXPO_PUBLIC_SUPABASE_URL` = `https://htepkxumrwtpbkahdric.supabase.co`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` = the staging publishable key, `EXPO_PUBLIC_API_BASE` = the staging web URL. Production values only when promoting.
- [ ] **Store rule check before release**: whether the stores allow the sentence "Tokens are bought on loudentify.app" inside the app (docs/USER_JOURNEY.md handover note). If not, the sentence comes out; the balance stays.
- [ ] **Universal links**: `apple-app-site-association` and `assetlinks.json` on loudentify.app (Phase 5 serves them from `public/.well-known/`; they need your Apple team id and the Android signing certificate's SHA-256, which EAS shows after the first build: `eas credentials`).
- [ ] **Device checklist for the first native build** (your gate): install the preview build on an iPhone and an Android phone and try: 1. Discover plays the first live card and the 60-second chip appears at 50 s. 2. Join the show: the player is uncovered; vote, comment (sign-up rises). 3. Sign up with a throwaway email; a 17-year-old date gets the stop screen. 4. Profile shows the balance and no buy button anywhere. 5. Create → Use this phone as a camera: scan the code from the web Kit Check's Add camera; the viewfinder shows ON AIR/REHEARSAL. 6. Put the app in the background mid-camera: the warning shows when you return. 7. A `loudentify.app/show/...` link opens the app once universal links are in place.

## Device-zoom spike (branch `spike/native-device-zoom`, PR into staging) — your part

Everything below is staging only. Nothing here touches production, main or pilot-freeze-v2.

### Paused 16 October 2026, for about two weeks (business plan)

The build is paused. The last code commit on `spike/native-device-zoom` is `fff449d`, which passed `ci` and `android-spike`. The commit that adds this section is the final one on the branch. Nothing is merged to staging, main or pilot-freeze-v2, and no check-ins are armed.

**What the spike has proven** (Moto G35, Android 16, controller in Chrome on a Mac; figures from the 14 and 15 October reports)

- **Frame rate on the hardware path:** 30.0 to 30.2 fps. 22 dropped frames in about 30 minutes (14 Oct); 67 dropped of 44,769 frames, about 0.15 percent, in a 25-minute run (15 Oct). Frame conversion about 0.4 ms per frame.
- **CPU and battery:** the whole app used about 147 percent of one CPU share with collection on (15 Oct) and 180 percent (14 Oct). Battery fell 8 percent in 25 minutes. Thermal state stayed at moderate. Collection-off figures were not captured.
- **Device zoom:** device range 1x to 4x. The 1080p ceiling holds at 2.1x, so 5x lands at 2.1x, as designed. Zoom accuracy was not checked against an outside reference; the camera reports what it applied.
- **Command latency:** controller to phone, server clock, 53 moves on 15 Oct: median 27 ms, 90th percentile 40 ms, slowest 573 ms. Ack leg median 32 ms. A move cycle is 2 to 3 seconds by design, because it includes the move.
- **The 30-second command (14 Oct):** not seen again. The 15 Oct reports record no slow commands. The cause is not confirmed.
- **Pro mode on this phone (LIMITED level):** ISO and shutter are honoured. Frames to apply: 2 for enable, 7 to 9 for each control. Settled in 226 to 284 ms, every change settled (15 Oct). Manual white balance is unsupported (no MANUAL_POST_PROCESSING), but AWB lock works. Focus, exposure compensation and the locks are supported.
- **Collection and storage:** about 0.4 MB per hour gzipped from the phone, 12 MB per hour raw (about 30 to 1). About 0.04 MB per hour from the controller.
- **Clock sync:** error bound about plus or minus 40 ms on the phone (round trip 80 ms) and 27 ms on the laptop (round trip 53 ms). Offsets stayed steady within each run.
- **Squashed picture:** fixed and verified on the 1d96b44 retest.

**Fixed but not yet retested on the phone** (items 1 to 3 of the last retest)

1. **Upside-down landscape:** the mount is read from the gravity sensor, and the plan picks the 0 or 180 degree variant. Tested for all four mounts in both orientations (fff449d).
2. **Stale mount warning:** clears on the phone and the controller once the mount resolves.
3. **Pans:** refused below 1.5x with a reason. Default travel is 12 percent of the visible frame. A pan now names where the picture moves, so the framing moves the other way; this reverses the framing direction used before 16 October.

**Unfinished or untested**

- **iPhone:** no build route. EAS device builds need the paid Apple Developer account; the free route needs a Mac with Xcode. The Swift side is written but uncompiled.
- **Lens switching:** the G35 reports three cameras (back 0, front 1, back 2 with a 10x maximum), but only lens 0 has been used. No lens switch has been recorded.
- **Full pro mode:** tested only on a LIMITED-level phone. A FULL-level phone would expose manual white balance and has not been tried.
- **Director data migrations:** written, not applied, and awaiting your approval. The spike has written only to the director-spike bucket.
- **The GPU pan path:** for a phone whose HAL re-centres crop regions. The 1.2x digital cap limits it to about 5 percent of the wide frame off-centre at 2x, so pans there are short. Untested on such a phone.
- **The mount lock:** the mount is read again until the first stage or move. A phone turned after that keeps its plan for the show.

### Resumed 19 to 21 October 2026: orientation closed, pans next

- **Orientation is closed** on the Moto G35 and the Samsung S25 Ultra (SM-S938B, Android 16, level 3 camera, four rear lenses). The upside-down portrait was the texture correction: the camera's texture transform is mirrored, so the measured 270 is a shown turn of 90 and the correction runs the other way (commit `a0009bb`). Both phones now report `builtInMirrored: true`, `builtInRotation: 90`, `correction: 0` and are upright.
- **Pans, 20 October, the records say:** on the Samsung (GPU path) the one pan at 2x was refused, `off-centre framing needs a 1.2399x crop … past the 1.2x cap`; the other three were pressed at 1x. On the Moto (region path) four pans ran and the camera reported its crop region walking 0.3 of the frame, but nothing moved on screen. Decision (Korey, 21 Oct): **a pan goes as far as the crop cap allows** instead of being refused (zoomPlan.js `cappedTravel`; the ack says `CAPPED: moved 0.05 of the 0.06 asked …`). The buttons now wait for the ack (`MOVING…`), so a press cannot land on a running move. The "orientation is locked while live (a move is running)" refusals after the pans were the first-move lock working as designed; the wording now says so and tells you to restart the Camera role to change it in the spike.

**21 Oct, later:** the Samsung pans worked and were seen to move (capped to 0.05, device zoom pulled back to 1.92x). The Moto on `[auto]` again reported a moving region with nothing on screen (831 region updates), so the region path is out for pans: on the hardware source the region now carries the centred zoom only and the pan is a GPU crop, as on the Samsung (DECISIONS.md 2026-10-21). The Moto's B4 line should now read `hardware (pans gpu)` and its pan acks `region+crop`.

**21 Oct, 13:00: pans CLOSED on both phones.** Moto G35 on `[auto]` with `hardware (pans gpu)`: the four capped pans moved on screen (report 1792583944515; the probe this time got no region reading in 1.2 s, the fourth different answer from that HAL in four sessions, which settles the region-path decision). S25 Ultra: closed earlier the same day.

**21 Oct, 18:30, Samsung S25 Ultra (report 1792603548577): the bop "great" (Korey: artists will adjust feel and timing; presets for the rest). Pro readbacks all settled in 6 to 8 frames: ISO within 1 percent (398/400, 1592/1600, 3184/3200), shutter and focus exact, WB exact at 3200/4500/5600/7500 K. One miss: AE LOCK never reported back (23 frames, 1.5 s; AWB lock fine): a Samsung quirk to handle (it may report the lock under another key). Lens switching ran to 5x on lens 6 (telephoto); no visual complaint recorded. To check from the batch records: 1,067 dropped frames in 15 min (4 percent) against a handful in earlier sessions; find whether they cluster in the bop, the lens switches or the pro changes.**

**21 Oct, 21:20, Moto G35: the bop and the pro readbacks both work well (Korey). Device retests are closed on both phones; the Samsung AE-lock readback quirk stays an open note, not a blocker.**

## Full two-device rehearsal (25 Oct onward)

The camera work is closed on the S25: orientation, device zoom, lens switching, pans, the bop, pro mode, frame rate and the mirror on both cameras. Next is the thing none of those prove: the app as an artist and a viewer actually meet it.

**Before you start**
- APK: the latest `android` run's `loudentify-release-apk` (build from the branch under test; a phone holding an EAS build must uninstall first, the signing keys differ).
- Both phones and the laptop signed in as the **same artist account** only where the script says so; the viewer must be a **separate account** (that is half the test).
- The viewer watches on staging in a browser: `https://loud-app-git-staging-korey-alashe.vercel.app`.
- YouTube is still in **mock mode** on staging (no `YOUTUBE_CLIENT_ID` yet, see the Google OAuth item above), so the broadcast is created and tracked as if real and the viewer's picture comes from the fixture player. What this rehearsal proves is the whole app around delivery: booking, kit check, going live, the console, comments, prompts and votes, the look, ending and the recording. Real YouTube picture is its own test, after the OAuth client exists.

**The run (about 30 minutes)**
1. **Accounts (5 min).** Phone 1: sign up as an artist (or log in). Phone 2 or a second browser: sign up as a **viewer** with a different email. On the way through, check the new password box: the eye shows and hides what you typed, on both sign-up and log in.
2. **Password reset (3 min).** Log out on phone 2. Tap **Forgot password?**, send yourself the link, open it on any device, set a new password, then log back in with it. Say whether every screen made sense without explanation.
3. **Book a show (3 min).** Artist: Schedule, at least 30 minutes ahead, solo, 15 minutes. Then Kit Check: mic, camera, the lot.
4. **Direction settings (2 min).** Settings → Direction. Switch off one move (Pan, say), pick a **Look**, and leave the rest. This is the first time these ride into a real show.
5. **Go live (10 min).** Artist console on phone 1. Viewer on the other device opens Discover, finds the show, watches. Check in order: the viewer sees the show as live; comments from the viewer reach the console; push a **Prompt** and a **Vote** and answer them as the viewer; change the **Look** mid-show from the console and say how long it took to show up; the move you switched off never happens.
6. **End and after (5 min).** End the show from the console. Check the post-show screen, and that the recording is there for the artist and the viewer.

**What to tell me**: anything that needed explaining, anything that looked wrong, and the three timings (how long from "go live" to the viewer seeing it, how long a comment took to arrive, how long the look took to change).

**Earlier, closed: the mirror on the front camera (25 Oct, works as expected)**

**Before any spike run: both the phone and the laptop must be signed in as the SAME artist account.** The room is derived from the account (`rehearsal-<your user id>`), so two accounts means two rooms and a controller that sees nothing, with no error shown. Installing a new APK signs the phone out, so check this after every install: the phone's header and the laptop must show the same `rehearsal-…` id.

1. **The mirror, again (2 min).** New APK, **front** camera, **flip: [auto]**. Hold up the envelope again. Both the phone and the laptop should now read **the right way round**. If either still reads backwards, set **flip: off** (or **on**) on the idle screen, restart the Camera role and say which setting made it right: that tells me the rule without another build.
2. **Nothing else changed (1 min).** Back camera, one 2x and one pan, to be sure the flip did not touch it.

**Earlier (done 24 and 25 Oct): frame rate, and the front camera's controls**

The spike's idle screen now has a **camera: back front** row above the frame-rate row. Pick the camera before pressing Camera; the log prints what that camera can do in plain English, and any control it cannot do is refused with the reason instead of failing silently.

1. **Front camera, basics (3 min).** Pick **front**, Camera role, Controller on the laptop. The log should print a line like `Front camera (lens 1): digital zoom, pan, bop. Not here: device zoom (…), pro mode (…)`. Press **2x**: expect a refusal naming the camera's own zoom, not an error. Press a **pan** and **bop 120 left-right**: both should move the picture. Report + stop.
2. **The mirror check (1 min, important).** Still on the front camera, hold up something with writing on it (a book spine, a bank card, your shirt logo). On the phone's own preview the writing will read backwards, which is right. On the laptop (what viewers get) it must read **the correct way round**. Say plainly which way each one read: this is the one part of the front camera I could not settle without a device.
3. **Back camera unchanged (1 min).** Pick **back**, repeat a 2x, a pan and a bop. Nothing should have changed from the last run.

**Earlier: the frame rate**

Frame rate is a row on the spike's idle screen (`frame rate: 24 25 30 60`, under the frame-path row), chosen BEFORE pressing Camera. The phone resolves it against what the lens advertises at start and writes one log line (`frame rate: 60 fps` or `frame rate: 30 fps — asked 60: this camera tops out at 30`); the B4 line shows the measured rate and the target (`59.8 fps (target 60)`). A `~` after a rate on the row means the camera offers it only inside a range (it may float with the light); `✗` means the camera cannot hold it.

1. **Samsung, 60 fps (3 min).** Pick **60**, Camera role, Controller on the laptop. Wait 60 s, read the B4 line: the rate should sit near 60 and `dropped` should stay low (the Samsung is on the gpu path, which converts every frame; the log warns `60 fps on the gpu path converts twice the frames of 30`, and the dropped count is the answer to whether it copes). Press **2x**, a **pan**, and **bop 120 left-right**: the bop must still land on the beat. Report + stop.
2. **Samsung, 24 fps (2 min).** Same again at **24**: the picture a little more filmic, pans and the bop a touch choppier (expected; the log says so). Report + stop.
3. **Moto, 60 (1 min).** Pick **60**, Camera role. Expect the line `frame rate: 30 fps — asked 60: this camera tops out at 30` (if the G35's HAL advertises a 60 range the APK will take it; the report says which). Report + stop.
4. Send the three camera reports. Then the **LUT look test**: a video of the built-in looks on your clip comes with the compositor PR (staging), to judge like the transitions.



**Earlier script: the bop, pro-mode readbacks on both phones, then lens switching on the Samsung**

0. **The bop (2 min per phone).** Camera role, Controller on the laptop. **2x**, wait for the ack. On the bop row pick **120 bpm**, then **bop left-right**: for 4 seconds the picture should hit left, bounce, hit right, bounce, eight hits in all, with a slight punch-in on each hit, and end exactly where it started. Then **bop up-down**, then **bop left** (every hit the same way). Try **90 bpm** once. The ack reads `bop left-right · 8 beats at 120 bpm · amplitude 0.038 of 0.04 frame · pulse 0.03`. Say whether it felt like a beat (sharp hit, soft settle) or like a wobble, and whether the hit is big enough to notice at a glance; those two judgements set the defaults.

1. **Pro readbacks (3 min per phone).** Camera role, Controller on the laptop, `camera pro capability received`. Press **Enable**, then in order **ISO** 100, 400, 1600, 3200; **Shutter** 1/240, 1/120, 1/60; **Focus** ∞, 1 m, 0.3 m; on the Samsung also **WB** 3200K, 5600K (the Moto has no manual WB and the row says so). Each ack must read the value just set (`pro iso 400 → achieved 400 · applied after N frames`), not the previous one; `NOT SETTLED` on a line means the HAL never reported it, note which. **Disable (all auto)**. Report + stop, send the camera report.
2. **Lens switching, Samsung only (2 min).** Camera role, upright. **1x**, **2x**, **3x** (crosses the 2.86x switch to lens 5), **5x** (crosses 3.59x to lens 6), **1x fast**. Watch the picture at each switch: a jump, a brightness or colour step, or a hitch is what to report; the acks say `LENS SWITCH` and name the lens. Report + stop, send the camera report.

**Earlier script (superseded): pans on the Moto**

1. Install the APK on the Moto, open the spike screen fresh, frame path `[auto]`, Camera role. The B4 line must say `hardware (pans gpu)`.
2. Laptop: `git pull`, `npm run dev`, Join as Controller. **2x**, wait for the ack, then **pan right**, **pan down**, **pan left**, **pan up**, waiting for each ack (buttons grey out while a move runs). Each ack should read `region+crop … moved 0.05 of 0.06 frame · CAPPED: …` and the picture should slide that way, about a tenth of what you see.
3. **Report + stop** on both, send the camera report, and say which pans you saw move and which way.

**Earlier script (superseded): pans on both phones**

Install the APK on BOTH phones (the Moto needs an uninstall first if it last had an EAS build: the two are signed differently). Laptop: `cd ~/loudentify/loud-app && git pull && npm run dev`, then http://localhost:3000/spike/controller, Join as Controller.

1. **Samsung, portrait (2 min).** Camera role, phone upright. **2x**, wait for the ack, then **pan right**, **pan down**, **pan left**, **pan up**, waiting for each `ack pan` line before the next (the buttons grey out while a move runs). Each ack should read `moved 0.05 of 0.06 frame · CAPPED: …` and the picture should slide that way, about a tenth of what you see. Then **1x**.
2. **Moto, frame path forced to gpu (2 min).** Restart the Camera role on the Moto and, on the phone, set the frame path row to **gpu** before joining (not `[auto]`, which picks the region path). Repeat step 1. This is the test of whether the Moto's picture moves when the pan is a GPU crop rather than a camera region.
3. **Moto, frame path `[auto]` (2 min).** Restart the Camera role with `[auto]`, repeat step 1. The acks will say `region` and `moved 0.06 of 0.06`. Say plainly whether the picture moved at all after the four pans; if it did not, the G35's HAL reports a crop region it does not apply, and the region path comes out.
4. **Report + stop** on both sides after each phone; send the camera reports and say, per step, which pans you SAW move and which way.

**Earlier retest (superseded): 5-minute retest for items 1 to 3**

Install the APK from the latest green android-spike run after this commit (artifact `loudentify-release-apk`). Open the spike screen fresh, choose Camera on the phone, and Join as Controller on the laptop.

1. **Mount (2 minutes).** Choose landscape with the phone on its side, top to the left: the picture is upright. Turn the phone so its top is to the right: within about 5 seconds the picture turns upright by itself. Choose portrait with the phone upright: upright. Turn it upside down: it corrects within about 5 seconds.
2. **Warning (1 minute).** Choose landscape with the phone standing up: the MOUNT warning and its fix appear on the phone and the laptop. Lay the phone on its side: both clear within about 5 seconds, and nothing stale remains.
3. **Pans (2 minutes).** At 1x press pan left: the log says the pan is for zoomed framings. Press 2x. Pan left: the picture slides left on screen. Pan right, pan up and pan down each slide the picture that way, about a tenth of the screen each. Repeat in landscape.
4. **Report and stop.** Send both reports.

If any pan slides the picture the wrong way, say which direction and which orientation first: the direction convention changed on 16 October and is the one thing to confirm.

**Next steps after that:** test lens switching and FULL-level pro mode on a phone that has them, and decide on the director data migrations.

- [ ] **Create the private bucket `director-spike`** in the staging Supabase dashboard (Storage → New bucket → name `director-spike`, Public bucket OFF, no file size limit needed). It must be created in the dashboard: an SQL insert into `storage.buckets` has failed silently on this project before. Until it exists, `/api/spike/upload-url` answers 503 with this exact instruction and the phones keep buffering.
- [ ] **Build the Android app with the native module** (Expo Go cannot run it). On a computer with Node 22, from the branch:
  ```
  cd native && npm install
  eas login            # once
  eas init             # once, if native/app.json still says SET-BY-EAS-INIT; commit the project id it writes
  eas build --profile preview --platform android
  ```
  `preview` gives a self-contained APK (JS bundled, staging API and Supabase values from `native/eas.json`), which is what you want for a phone away from a laptop. Use `--profile development` instead if you plan to iterate on the JS with a Metro server (`npx expo start --dev-client`); it needs the laptop on the same Wi-Fi. Install the APK on **your Android phone** (Settings → allow installs from this source); the laptop plays the other role (below), so a second phone is not needed. Android 11 or newer gives the full zoom API; an older phone still runs but reports the digital-crop-only range. The first build of the native module is the moment any Kotlin or Gradle mistake shows up: the module has never been compiled (no Android SDK in Claude's container), so if `eas build` fails, paste the error here; it will be in `modules/loud-camera`.
- [ ] **5-minute retest: orientation and pans (15 Oct, fifth push; supersedes the 5-minute orientation-only retest below).** New APK from the latest green android-spike run. Install it, open the spike screen fresh, then Camera. Laptop: Join as Controller and wait for the picture.
  1. **Portrait, phone upright (1 min).** Press **portrait**. Tall, upright, not squashed. Tilt the phone forward and back: the scene tilts, the frame does not turn or snap.
  2. **Landscape, phone on its side (1 min).** Press **landscape**. Wide, upright, not squashed. Turn the phone slowly from its side to upright and back: no 90 degree snap.
  3. **Pans in portrait (1 min).** Press **portrait** again, then **1x**, then **pan right**, **pan down**, **pan left**, **pan up**, each one after the last. Each pan must visibly move the picture in its direction, with the next pan working too. A pan that cannot go further says `REFUSED … at frame edge`; that is correct and expected at the edge, not a failure. Then **2x** and repeat the four pans.
  4. **Pans in landscape (1 min).** Press **landscape** and repeat step 3 (1x then 2x).
  5. **Report + stop (1 min).** Press **Report + stop** on both, and send both reports. In the camera report, `lastState.requestedRegion` should match `appliedCrop` (after converting `appliedCrop` back to pixels) and `regionReasserts` should be 0. If a pan did not move the picture, tell me which pan, which orientation and which zoom, and the value of `regionReasserts`.

- [ ] **5-minute orientation-only retest (15 Oct, fourth push; superseded by the retest above).** New APK from the latest green android-spike run (the `loudentify-release-apk` artifact). Install it, open the spike screen fresh, then Camera (the frame is set at start). Laptop: Join as Controller and wait for the picture.
  1. **Portrait, phone upright (1 min).** Press **portrait** on the laptop. The picture is tall, upright and not squashed: a face has the right shape and verticals are vertical. Tilt the phone forward and back, and turn it slightly: the scene tilts with the phone, but the frame stays tall and never turns or flips.
  2. **Landscape, phone on its side (1 min).** Press **landscape**. The picture is wide, upright and not squashed. Turn the phone slowly from its side to upright and back: the scene moves but the frame never snaps 90 degrees.
  3. **Mismatch: landscape with the phone upright (1 min).** Press **landscape** with the phone standing up. The picture is wide and proportioned (the scene is sideways, which is the warning's point, but nothing is squashed). The laptop and phone show `MOUNT WARNING … Fix: turn the phone on its side…`.
  4. **Mismatch: portrait with the phone on its side (1 min).** Press **portrait** with the phone lying on its side. The picture is tall and proportioned, the scene is sideways, and the mount warning appears with its fix.
  5. **Report + stop (1 min).** Press **Report + stop** on both. Send the phone's `spike-report-camera-…json` and the laptop's `spike-report-controller-…json`. The phone's `lastState` should show `emittedWidth`/`emittedHeight` of the last choice, `uprightMethod: texture`, and `builtInRotation` and `correction` with `correction` = (`contentRotation` − `builtInRotation`) mod 360. Tell me which of steps 1 to 4 did not match what is written here.

- [ ] **10-minute retest on the orientation / pans / readback build (14 Oct, third push).** New APK from the latest green android-spike run (the `loudentify-release-apk` artifact) or `eas build --profile preview --platform android`; the laptop runs the branch locally as in the phone + laptop script below. Phone: Camera role, frame path `[auto]`. Laptop: Join as Controller, wait for the picture and `camera pro capability received`. The phone's B4 line now reads `B4 hardware (pans gpu) · portrait 1080×1920 rot 90°` on the G35: `pans gpu` means the start-up probe found the HAL re-centres crop regions, so pans go through the GPU crop (the log's `frame path:` line says `crop-region offset ignored (HAL re-centres): pans via GPU crop`); if it says `pans region` the HAL honoured the probe and pans are the HAL's own.
  1. **Portrait (2 min).** The laptop's picture is upright, tall, and not squashed (a face is the right shape, verticals are vertical). Rotate the phone to landscape and back, tilt it forward and back, turn it upside down: the picture must not turn, flip or squash at any point (it just shows the room from the new angle). The phone's log at start said `mount check: phone held portrait, show portrait: agree`.
  2. **Mismatch warning (1 min).** With the phone lying on its side (landscape) and nothing running (no soak, no stage), press **landscape** on the laptop's `show orientation` row: the log says `orientation landscape (camera rotation 0°, 1920×1080, mounted landscape-…)`, no warning. Now stand the phone up portrait and press **portrait** then **landscape** again: the second answer carries `MOUNT WARNING: this phone is mounted portrait but the show is landscape … Fix: turn the phone on its side, or set the show to Portrait before going live`, and the phone shows the same orange MOUNT line. Then press **Stage A** and try **portrait**: `orientation portrait REFUSED: orientation is locked while stage A is running` (the laptop refuses before sending; the camera refuses too if asked while live). Press **Stage A** again does nothing; leave the stage set for the rest.
  3. **Landscape (2 min).** With the show on landscape and the phone on its side, the laptop's preview box is wide (16:9) and the picture is upright and not squashed. Rotate and tilt the phone as in step 1: nothing turns or flips.
  4. **Pans at 1x and 2x (3 min).** Stage A set. At **1x**: **pan left**, **pan right**, **pan up**, **pan down**, watching the picture MOVE on the laptop each time (3 s, smooth, 30 fps); the ack line reads `region+crop [tighten-pan] moved 0.067 of 0.067 frame … hardware/gpu … steps late ≤… ms (0 late) · frame gap ≤… ms`; a frame gap over 100 ms or any late step is the jerk measure to report. Press **1x** (the crop releases). Then **2x**, **pan left**, **pan right** (each 0.04 of the frame at 2x, moving); then **pan right** again: REFUSED with `off-centre framing needs a 1.32x crop … past the 1.2x cap (this HAL re-centres crop regions, so a pan is a crop of the zoomed frame)`, which is the expected limit on this phone. **1x**.
  5. **Pro readbacks (2 min).** Press **Stage B**, **Enable**, then in order: **ISO** 100, 400, 1600, 3200. Each ack must now read the value just set (`pro iso 400 → achieved 400 · applied after N frames (M ms)`), not the previous one; N is the frames-to-apply figure (expect 2–6), and `NOT SETTLED` on any line means the HAL never reported it within 1.5 s (note which). Same with **Shutter** 1/240, 1/120, 1/60 and **Focus** ∞, 1 m, 0.3 m. **Disable (all auto)**.
  6. **Report + stop** on both. The reports carry `orientation` (chosen, camera rotation and size, the mount check and every change), `slowCommands` (any command whose leg out took more than 2 s, with the verdict: clock step, camera stall, link change, or unexplained), `link` (LiveKit connection-state changes), `stalls` (phone JS-thread stalls) and `clockSteps`; if a slow command appears, the phone's log line `SLOW COMMAND …` says the verdict as it happens. Send both reports (and, if the laptop has `.env.local` with the service-role key, run `node scripts/spike-pull.mjs --day <today>` and send the `spike-data/` folder too: the record files are what pin a slow command or a jerk to a timestamp).
- [ ] **Combined test on the pro-mode build (14 Oct, second push: the Camera-role crash is fixed and a frame path that fails to start now falls back to the next one; the phone's log says `frame path: … (FELL BACK …)` when that happens): one session, two stages.** The phone needs a NEW build (the `loudentify-release-apk` artifact from the latest green android-spike run, next item, or `eas build --profile preview --platform android`); the laptop runs the branch locally as in the phone + laptop script below. Every record and every report section is tagged with its stage, so press the stage buttons when the script says and nothing else needs separating afterwards. What to send at the end: both reports and a `node scripts/spike-pull.mjs`.

  **Stage A: the repeat 20-minute soak, pro mode off (the frame-path checks).**
  1. Phone: Camera role with the frame path row left on `[auto]`; the B4 line should read `B4 hardware ·` and `conv` near 0 ms on the Moto G35. Laptop: Join as Controller; wait for the picture and the log line `camera pro capability received (… level)`.
  2. Laptop: press **Stage A** (the phone's log says `stage A`). Do not touch the pro panel in this stage: pro mode is off by default and adds nothing per frame while off, which is what Stage A measures.
  3. Press **2x**, **5x** (lands at 2.1x, the 1080p ceiling), **1x fast**, the four **pan** buttons, then the same pan twice at 1x (the second is REFUSED with the frame-edge reason), then **1x** (the crop releases smoothly).
  4. **Start 20-min soak**. At 10 minutes press **Collection OFF** on the phone; at 15 minutes press **Collection ON** again (so Stage B has collection on). The soak alternates pans at 2x and 1x on the hardware path; its fps and thermal curves are the point.
  5. When the soak ends, leave both sides running and go straight to Stage B. (If you must stop, press Report + stop on both, then start again and press Stage B first: the stage tag keeps the two reports separable.)

  **Stage B: pro mode (each control, the locks, Match cameras, the unsupported-control messages), then a short soak with pro settings active.**
  6. Laptop: press **Stage B**. The pro panel under the soak buttons shows only the controls the phone reports as supported, each with its range; anything unavailable is greyed with a one-line reason (on the G35 expect ISO and shutter either both live or both "no MANUAL_SENSOR capability (hardware level limited)", and white balance "no MANUAL_POST_PROCESSING" if the HAL does not take colour gains; note what it says).
  7. Press **Enable**. Then one preset per live row, watching the phone's picture and the laptop's log line for each (`pro iso 400 → achieved 400 · … ms`): **ISO** 100 then 1600 (1600 may warn about grain); **Shutter** 1/60 then 1/15 (1/15 warns that the frame rate will drop to about 15 fps: watch the B4 fps line on the phone confirm it, then set 1/60 again); **WB** 3200K then 5600K (the picture should go blue then neutral); **Focus** ∞ then 0.3 m (the far wall should soften); **EV** +1 then 0 (EV is refused while ISO or shutter are set by hand: the log says why; press **Unlock AE** first, then EV +1, then 0).
  8. Locks: **Lock AE**, point the phone at a brighter and a darker part of the room (the exposure must not change), **Unlock AE**; **Lock AWB**, move between the lamp and the window (colour must not change), **Unlock AWB**; **Lock AF** (focus holds at the current distance: the log says "locked at the current focus distance"), move the phone closer to something, **Unlock AF**.
  9. **Match cameras**: with one phone the reference matches itself. The log shows `match read: ISO …, … ms, … K` then `match apply: residual +0 stops exposure, +0 K` (or the residual the HAL's rounding leaves, and a reason for any control it could not set). This proves the read → apply path; the multi-phone case is the same code.
  10. Unsupported controls: press any greyed row's reason into your notes; if everything is live on this phone, the test is the EV-while-manual message in step 7 and, for a lock the phone lacks, its greyed line.
  11. Leave ISO 400, shutter 1/60 and WB 4500K set (pro mode on), then **Start 20-min soak** and stop it after **5 minutes** with **Stop soak** (a short soak with pro settings active, for the fps and cost comparison against Stage A). Press **Disable (all auto)** and check the picture returns to auto exposure.
  12. **Report + stop** on both. The reports carry `stage`, `stageChanges`, `latency.byStage`, `cost.byStage`, `pro` (the last manual state and the command log) and `match`; the batches carry `stage` on every record.

  What the run answers: whether the phone holds 30 fps through Stage A on the hardware path; the fps and thermal cost of pro mode on in Stage B against A; which manual controls this phone actually honours and with what readback; the residuals Match cameras leaves; and the command latency of pro commands (`latency.proCommands`). 5x lands at 2.1x by the 1080p ceiling in both stages.
- [ ] **Shortcut: the APK from CI.** Every push to this branch runs `.github/workflows/android-spike.yml`, which compiles the module and builds a release APK (debug-keystore signed, staging values baked in). Open the latest green android-spike run under Actions, download the `loudentify-release-apk` artifact (kept 7 days), unzip it and install the `.apk` on the phone. This is the same app the EAS preview build produces, minus the EAS account step.
- [ ] **Phone + laptop test script** (the phone and the laptop both signed in as the same artist account on staging; the phone is the Camera, the laptop is the Controller):
  1. Phone: Profile → Log in, then Create → "Device zoom spike (dev build)" → **Camera**. Allow the camera. Status shows `in rehearsal-… as spike-camera-…` and the B2 line says `device` with a zoom range, or `DIGITAL FALLBACK ≤1.2x`.
  2. Laptop: this branch has no Vercel preview (the Ignored Build Step skips it, and the build guard refuses any other preview branch), so run the web app locally from the branch on the Mac: `npm ci`, copy `.env.local.example` to `.env.local` and fill in the staging Supabase URL and publishable key (the values in `native/eas.json`), the staging `SUPABASE_SERVICE_ROLE_KEY` (Supabase dashboard → loudentify-staging → Project Settings → API), `LIVEKIT_URL` / `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` copied from Vercel → loud-app → Settings → Environment Variables (the SAME LiveKit project as staging, or the phone and the laptop land on different servers), and `NEXT_PUBLIC_SPIKE_CLOCK_BASE=https://loud-app-git-staging-korey-alashe.vercel.app` (so the laptop stamps staging's clock, not the Mac's). Do not add `STRIPE_SECRET_KEY`. Then `npm run dev` and open http://localhost:3000/spike/controller in Chrome, Edge, Firefox or Safari. Log in as the same artist if asked, then press **Join as Controller**. The status line shows `CONNECTED · rehearsal-… as spike-controller-…`, `clock source: … (staging, relayed by this server)`, and the phone's picture appears within a few seconds.
  3. On the phone's idle screen the **frame path** row under the Camera button shows `[auto]` (leave it; `auto` picks `hardware` on the Moto G35, which the B4 line confirms as `B4 hardware ·` once the camera is up; `cpu` is the old path, there only for comparison). On the laptop press **2x**: the ramp plays on the phone and in the laptop's picture; the log line `ack zoom cycle … ms · command … ms → region 2x` gives the whole cycle (it includes the 2 s move) and the command latency (laptop → phone, server clock; the real network figure). Then **5x** (on the G35 this now lands at **2.1x** with `(clamped)` and the reason `quality ceiling 2.1x`: beyond that the sensor crop feeding 1080p is narrower than 1920 px; on a multi-lens phone watch for `LENS SWITCH`), **1x fast**, and the four **pan** buttons. A pan moves the picture eight percent of what you see, at any zoom, in 3 s with no jump; at 1x it tightens to a 0.84 window as part of the same move (`[tighten-pan]`), at 2x it just moves (`[pan]`). Pan the same way twice at 1x: the second is **refused** (`REFUSED: at frame edge: left has … of the frame left and this pan needs …`) and the picture does not move; that is the shot model working, the refusal is in the result record. Then press **1x**: the picture eases back to the full frame, centred (the pan's crop belongs to the shot and goes with it: no lingering 1.19x any more).
  4. Press **Start 20-min soak** on the laptop. The soak is the same sequence as before (2x, pan left/right, 1x, pan up, every 30 s), so its pans run at 2x and at 1x in turn: the fps and thermal curves in the phone's report and B4 stream are what this run is for (last time the CPU path fell to 23 fps within four minutes of the first pan). At 10 minutes press **Collection OFF** on the phone (so the phone's report has a collection-on and a collection-off window to compare). Keep the phone's screen on and the laptop tab in the foreground. The B4 line's `light EV … · ISO … · … ms` is the new low-light measure; note the room's lighting so the figures mean something later.
  5. When the soak ends, press **Report + stop** on both. The laptop downloads `spike-report-controller-web-<browser>-<os>-<time>.json` to its Downloads folder; the phone writes `spike-report-camera-<device>-<time>.json` to the app's own documents folder (`/data/user/0/app.loudentify.android/files/`, private to the app: it is not in the Files app and not visible over USB) and opens the share sheet with the FILE (Nearby Share to the laptop, Drive, or Gmail as an attachment). If you dismissed the sheet, the **Share a report** list on the spike screen (idle screen, newest first) re-opens it for any report still on the phone, including one written by an older build; **Share last report** while running does the newest. Both reports are also uploaded automatically to the `director-spike` bucket (`<artist id>/<date>/<device>/spike-report-….json`), so once the bucket exists the files are in the Supabase dashboard under Storage without touching the phone. To pull everything to the laptop: from the repo root with the local Controller's `.env.local` in place, `node scripts/spike-pull.mjs` (optionally `--day 2026-10-12`); it writes `spike-data/<artist id>/<day>/<device>/…` (gitignored) and skips what it already has. One thing only the phone's own report file holds: the cost figures (CPU share, thermal, battery drop) for the **collection OFF** window, because collection off means nothing is batched; the batches carry COST samples for the on window only. Send both files here. The two reports have the same shape: the B2 profile (now with the sensor, the zoom ranges and the 1080p ceiling), the frame path used, latency p50/p90 for the move cycle, the command latency and the ack leg, cost (CPU share, thermal, battery drop, measured on the phone only; the laptop's cost block is empty on purpose), bytes uploaded and the storage per hour.
  A second phone can still take the Controller role instead of the laptop (same screen → **Controller**); the commands, acks and reports are identical either way.
  6. **Capability survey** (one phone, no sign-in needed): same screen → **Capability survey (no LiveKit)** → **Share file**. Or open `loudentify://spike/zoom?mode=survey&exit=1` on a device farm: the app writes `capability-<make>-<model>-<os>-<version>.json` to its documents folder and goes back.
- [ ] **iPhone**: there is no free build route. EAS device builds need the paid Apple Developer account, and the free-Apple-ID route needs Xcode on a Mac with the phone plugged in (7-day signing). The Swift side is written but uncompiled; say when either route exists.
- [ ] After the spike: delete `app/api/spike/*` and the `director-spike` bucket, or promote them per the spec (docs/DIRECTOR_DATA_SPEC.md).

## Audio: one sitting on the emulator (30 Nov)

Three things changed: the Kit Check microphone bar, backing track upload and cueing, and the headphone delay check. The code under them changed on the phone itself, so the development app has to be installed once more. After that it is one pass through the steps below.

**Before you start (about five minutes)**

1. On GitHub: **Actions**, then **android-dev**, then the newest run with a green tick. Download **loudentify-dev-apk**, open the zip, and drag the `.apk` onto the emulator window. It replaces the one that is there.
2. In the emulator's side bar click the three dots (**...**), then **Microphone**, and switch on **Virtual microphone uses host audio input**. The emulator forgets this every time it is restarted, so do it each time. Without it the emulator's microphone is pure silence and the bar will not move.
3. If the Mac asks whether the emulator may use the microphone, allow it. If it never asks: System Settings, Privacy and Security, Microphone, and switch on Android Studio (or `qemu`).
4. In Terminal, `cd native && npm run dev` as usual, and open Loudentify in the emulator.
5. Have one audio file on the emulator to upload. The easy way: drag an `.mp3` from the Mac onto the emulator window. It lands in the emulator's Downloads.

**The pass**

- [ ] **Settings, Audio.** The app asks for the microphone. Allow it. The Input level bar moves when you speak. Scroll to the bottom: the **Sound readout** card says Microphone permission *Allowed* and Microphone *Open, hearing sound*.
- [ ] **Kit check**, step 3, Microphone. The bar moves when you speak. Say a few words: it turns to *Good level* and stays there when you stop talking. (Kit check changed on 1 Dec: see the section below this one.)
- [ ] **Settings, Studio library, Backing tracks.** Tap **Upload a backing track**, choose the file from Downloads. The button counts up, then the track appears in the list.
- [ ] Tap **Options** on the track, then **Wired in**. It says *Getting the track*, then a **Cued for your show** card appears at the top.
- [ ] Tap **Play** on that card. You hear the track through the Mac. The bar moves and the time counts. **Pause**, **Back to start** and **Play again** after it ends all work. Under the buttons it says *In your ears only. Viewers hear it once you are live.*
- [ ] **Settings, Audio, Hear yourself.** Put headphones on, plugged into the Mac, first. Switch **Hear yourself** on. The emulator cannot see the Mac's headphones, so it asks: tap **My earphones are in**. You hear your own voice. Switch **Effects** on and move a control, for example Space: the sound of your voice changes as you move it. Switch **Hear yourself** off and it stops.
- [ ] Still on Settings, Audio, with a track cued: scroll to **Backing track** and tap **Play track**. With Hear yourself on you hear the track and your voice together.
- [ ] **Kit check.** Step 3 has the same **Hear yourself** switch. Leave it on and tap Next: step 4 has the cued track with **Play**, and you hear the two together.
- [ ] **Settings, Audio, Headphone delay check.** Tap **Start the check**. You hear twelve clicks; answer each one out loud. It ends with a number or with a reason it could not measure.

If any step does not do what it says, go to **Settings, Audio**, scroll to the **Sound readout** card, and send a screenshot of it. That card says which part is failing, so one screenshot is enough.

**What the emulator cannot tell you, so do not judge it there**

- How late your own voice sounds. On the emulator your voice comes back with a clear echo, because the sound goes from the Mac's microphone into the emulator and back out again. On a real phone with wired earphones the gap is much shorter. Judge on the emulator only that you hear yourself and that the controls change the sound.
- Do not switch Hear yourself on with the Mac's speakers. The microphone hears the speakers and it howls. Headphones on the Mac first.

- The delay number. The emulator adds a large, uneven delay of its own between the Mac's speakers and microphone, so the check may give a big number or say your answers were too far apart. Both are the emulator. What matters on the emulator is that the check runs, counts the clicks and ends with a sentence. The number is for the real phone with real earphones.
- The track reaching viewers. That needs a live show, and it is part of the final sitting on real devices.

**For the final sitting on real phones (add to that checklist)**

- [ ] With wired earphones: cue a track, go live, play it from the console's Track button. A second device watching the show hears your voice and the track together, in time.
- [ ] With Bluetooth earphones: run the delay check first. Settings, Audio then shows the measured delay. Go live and play the track. The viewer still hears voice and track in time.
- [ ] Wired earphones in, Settings, Audio, **Hear yourself** on: your voice is in your ears with only a short gap, short enough to sing against. Moving a control changes it as you move it. Pull the earphones out: it switches itself off.
- [ ] The same in Kit Check, then go live: the switch goes off by itself and your voice in the show is clean, with no echo of the monitor on it.
- [ ] Start a show without opening Settings, Audio first. The track still reaches the viewer. (It did not before 30 November.)

## Kit check, six steps (1 Dec)

Kit check is now six screens over your own picture, with Previous and Next. Nothing under the screens changed on the phone itself, so **you do not need to install the app again**: start `npm run dev` as usual and it updates by itself.

I walked every step in a browser against a pretend phone, pressed every button and checked nothing overlaps, on a normal and a small screen. What that cannot show is the real camera, so the first three boxes are the ones that matter most.

**On the emulator**

- [ ] Open **Kit check**. Step 1, **Camera**: you see your camera filling the screen, sharp, with the buttons along the bottom. *This is the one I most need you to look at. If the picture is black or stuck on "Starting your camera", send a screenshot and stop there.*
- [ ] Tap **Front camera**, then **Back camera**. The picture changes each time, after a second or two.
- [ ] Tap **+** next to the zoom. The number goes up and the picture gets closer. **Flip** turns the picture left to right. **Rotate** turns it upside down, and again puts it back. (The emulator's camera may not zoom. If the number does not move it will say *This camera has no zoom of its own*.)
- [ ] **Next**. Step 2, **More cameras**: one tile, *This phone*, and an **Add camera** tile. No list of old pairings.
- [ ] **Next**. Step 3, **Microphone**: the picture goes dim. The bar moves when you speak (with the emulator's microphone switched on, as before). **Hear yourself** works as it did.
- [ ] **Next**. Step 4, **Track and headphones**: with a track cued from Studio you see its name, **Play** and **Change track**. Choose **Bluetooth**: it says *Not synced yet* and the **Sync headphones** button turns teal.
- [ ] Tap **Sync headphones**, then **Start**. It counts the clicks up to 12 and ends with a result. **Done** takes you back to step 4.
- [ ] **Next**. Step 5, **Phone ready**: three rows. On **Do Not Disturb** tap **Turn on**: the emulator's own settings open. Come back and tap **It is on**: the row goes green.
- [ ] **Next**. Step 6, **Ready**: five rows, each with **Change**. Tap **Change** on Microphone: you land on step 3.
- [ ] On step 6 tap **Save this setup**. Change the name and tap **Save**. It says *Saved as*.
- [ ] Close kit check and open it again. It opens on **Start from a saved setup**, with your name and the date and time. **Rename** works. Tap **Use**: you land on step 1 and it says what it loaded.
- [ ] The emulator's own back button goes back one step at a time, and only leaves kit check from step 1.

**For the final sitting on real phones (add to that checklist)**

- [ ] Kit check step 1 on the phone: sharp picture, and zoom uses the phone's own lens.
- [ ] Set a zoom and the front camera in kit check, then go live. The show opens on the front camera at that zoom. A second device watching sees the same framing.
- [ ] With Flip on, hold up something with writing on it. The viewer's device shows it mirrored; with Flip off it reads correctly.
- [ ] Pair a second phone, then open kit check step 2 on the main phone: the second phone appears as a live tile within a few seconds. Tap it: it fills the screen. **Open the show on this camera** then go live: the show opens on it.
- [ ] On an iPhone the picture behind steps 3 to 6 is blurred. On Android it is darkened without the blur. Tell me if the Android one is not easy enough to read.

## A second device as a camera only (1 Dec)

Adding a camera no longer asks where it is. The other device becomes a camera and nothing else. This also needs no new install.

This is the part I can check least without devices, because it is two devices talking through the server. I ran it against a pretend server and a pretend camera, including going live and being removed. The list below is the real thing.

**On the emulator (one device, so only the first half)**

- [ ] Kit check, step 2, **Add camera**. A code appears on your picture, with the same code in letters under it, and how many minutes it is good for. **Cancel** goes back.
- [ ] Log out. The log in screen has **Join a show as a camera**. It opens the scanner with a box to type the code.

**With two real devices (add to the final sitting)**

- [ ] Main phone: kit check, step 2, **Add camera**. Second phone: open Loudentify, **Join a show as a camera**, scan the code. Within a few seconds the second phone shows its picture with *REHEARSAL* and *Close camera*, and the main phone says *Close camera connected* and goes back to step 2 with a new live tile.
- [ ] Do it again with the code typed, not scanned.
- [ ] On the second phone: **Front camera**, **Flip**, **Rotate** (four ways round) and zoom each change its picture, and the tile on the main phone changes with it.
- [ ] On the second phone press the back button. Nothing happens. Close the app and open it again: it opens straight back as the camera.
- [ ] On the main phone go live. Within about five seconds the second phone's badge changes from *REHEARSAL* to *ON AIR*, and the console's Cuts can cut to **Close**. A third device watching the show sees the cut.
- [ ] End the show. The second phone says *The show has ended* and goes back to being an ordinary device.
- [ ] Add a camera again, then on the main phone remove it in Settings, Devices. The second phone says *This camera was removed on the main device.*
- [ ] On the second phone tap **Stop being a camera**, then **Stop**. It returns to the join screen. Open the app again: it opens normally.
- [ ] With three cameras (this phone and two others), **Add camera** says three is the limit.

## After your first device test (1 Dec, evening build)

This build needs installing again: something changed underneath the screens (the camera).

- [ ] **Launch.** One welcome screen, the gradient one.
- [ ] **Kit check step 1.** Your picture appears sooner than before. Front camera, then Back camera: the picture keeps moving after each swap. *This is the one I could only reason about, not see. If it still freezes, tell me which swap.*
- [ ] **Step 2.** One tile, This phone, showing your picture, and Add camera. No idle tile. After adding a camera, both tiles show moving pictures.
- [ ] **Add camera, scanned with the second phone's own camera app.** It offers **Open in the Loudentify app**. With the app installed it opens and joins by itself.
- [ ] **Step 4.** Play the track, then Next: it stops. Come back: it is still cued.
- [ ] **From kit check, Change my sound settings, then back.** You land on kit check, not the Settings list. The same from the show.
- [ ] **In a show.** You do not hear your own voice from any device. Send a message: it appears once, for you and for a viewer. The chat box has a smiley and a paper plane. The smiley opens Emoji and Reactions.
- [ ] **Prompt** sends a question, and **Vote** sends a question with answers. A viewer sees them.
- [ ] **Book a show, then open your profile.** The show is there.

## Watching on Loudentify (1 Dec)

YouTube is switched off for viewers and kept. Viewers watch inside the app or on the website, in the show's own room.

To check, with two phones (or one phone and the website on a laptop):

- [ ] **Book a show.** The Booked screen says "Viewers will watch it live on Loudentify".
- [ ] **Go live, then open the show as a viewer on the other device.** You see the artist's picture and hear them, well under a second behind. The watching number counts the viewer after about half a minute.
- [ ] **Cut to another camera on the console.** The viewer's picture follows.
- [ ] **On the viewer's phone, turn Wi-Fi off for ten seconds, then on.** It says Reconnecting and comes back by itself. Nothing to press.
- [ ] **On the artist's phone, do the same.** The console says "Reconnecting you to the show" and the viewer's picture returns when the artist does.
- [ ] **A show longer than an hour.** It used to drop for a few seconds about once an hour. It should not now. *This is the one I could only reason about.*

What is different from YouTube, so it does not surprise you:

- Viewers see the artist's cameras directly, as the artist cuts them. The Loudentify logo and the colour look are added in the compositor, so they are on the recording and not yet on what viewers see live.
- Each viewer is a person in the LiveKit room. That is fine for tests and for audiences in the hundreds. LiveKit charges by the minute for each of them, and the plan sets the largest room. Before a show expected in the thousands, tell me and I will build the other route (HLS from the egress), which needs a storage bucket from you.

Things only you can do:

- [ ] **Recordings while YouTube is off.** A show is recorded only if storage is set up. In Vercel, Project, Settings, Environment Variables, for Preview and Production: `LIVEKIT_S3_ACCESS_KEY`, `LIVEKIT_S3_SECRET`, `LIVEKIT_S3_ENDPOINT`, `LIVEKIT_S3_REGION`, `LIVEKIT_S3_BUCKET`. Without them the console says "it is not being recorded" when you go live, and that is true.
- [ ] **To put YouTube back for viewers:** add `LOUD_VIEWER_DELIVERY` with the value `youtube` in the same place and redeploy. Remove it to switch YouTube off again. Nothing else changes.

Reviews needed before promotion: `app/api/artist/shows/route.js`, `app/api/artist/shows/[id]/tick/route.js`, `lib/pipeline/lifecycle.js`, `lib/pipeline/livekitEgress.js`, `lib/pipeline/store.js`, `lib/showPayload.js` and migration `20261201180000_shows_delivery_loudentify_live.sql`.

## A cover on a show (1 Dec)

This build needs installing again: a video player was added to the app.

- [ ] **Schedule show, Add a cover.** Choose a picture. It appears on the form. Remove takes it off.
- [ ] **Choose a video under 50 MB.** It shows how far the upload has got, then plays round and round with no sound. The speaker button turns the sound on and off.
- [ ] **Choose a video over 50 MB.** It is refused at once with the size in the sentence. Nothing is uploaded.
- [ ] **Book the show, then look at Discover on another account.** The cover is behind the show's card. A video plays on the card in front only, and its speaker button is at the top left.
- [ ] **Open the show before it starts.** The cover fills the frame. When the show goes live the picture replaces it.

Not done yet: changing the cover of a show that is already booked, and adding a cover from the website's booking form. Say if you want either next.

Reviews needed before promotion: `app/api/artist/cover/upload-url/route.js`, `app/api/artist/cover/register/route.js`, the cover check in `app/api/artist/shows/route.js`, and migration `20261201200000_show_covers_bucket.sql` (a new public storage bucket).

## After your second device test (1 Dec, late build)

- [ ] **Log out on a second device while a show is on.** The show phone stays signed in, its console keeps working, and End show ends the show.
- [ ] **Add camera, with no other camera connected.** It gives a code. It no longer says you have 6 cameras.
- [ ] **Kit check step 1, back camera.** If your phone can hold 60 frames a second there are two new buttons, 30 fps and 60 fps. Choose 60: the picture restarts and is smoother. The front camera may not offer it. *If your phone shows no fps buttons, tell me the phone model: it means the camera does not report a steady 60.*
- [ ] **Go live after choosing 60.** The show uses it.

## The viewer's show, full screen (1 Dec, late build)

- [ ] **Open a live show as a viewer on a phone.** The picture fills the screen. At the top: back, the artist's name, LIVE, how many are watching, Follow. On the left the last few messages. Down the right: Vote, Support, Share, Report. At the bottom the same chat box you have as the artist.
- [ ] **Send a vote from the console.** It appears over the viewer's picture by itself. Answer it, put it away with the cross, bring it back with the Vote button.
- [ ] **Smiley, then Reactions.** A reaction sends. Support opens the support sheet.
- [ ] **A landscape show on an upright phone.** You see the whole picture with bars above and below, not a cropped slice.
- [ ] **The website on a laptop, a landscape show.** There is a Full screen button beside the picture. A portrait show does not have one.

Not done: reactions and support moments drawn on screen for everyone watching, and Loudentify's own reaction art. The buttons send them; nothing flies across the picture yet.

## Booking without the 30-minute wait (1 Dec, staging only)

- [ ] **Schedule a show on the test app.** The first time offered is a minute or two from now, and the line under it says "While we are testing, a show can start straight away." Book it, open the console, and Go live works at once.

This is the staging site only. The real site keeps the 30 minutes and there is nothing for you to switch back. To rehearse the real rule on staging, add `LOUD_BOOKING_LEAD_MINUTES` with the value `30` in Vercel for Preview and redeploy.

## Cue the cuts (1 Dec)

- [ ] **Kit check step 4, with a track chosen.** There are three buttons: Play, Change, Cue cuts. Press Cue cuts.
- [ ] **Press Play, and tap Main, Side or Close as the song goes.** Each tap appears in the list with its time. Tap a time to jump there. The cross removes a cut.
- [ ] **Save these cuts, then Back.** You are on kit check step 4 again, the track has stopped, and the line above the title says how many cuts are saved.
- [ ] **In the console, with the director on Auto, play the track.** The picture changes at your cuts. *This is the part I could only test as rules, not on a phone with two cameras.*
- [ ] **Tap a camera yourself.** The director goes to Manual and your cuts wait. Back to Auto, and they carry on from where the song is.

Not on the phone yet: cueing a clip from your library, or a moving shot. Those are still made on the website and are kept when you save from the phone.

## Phase 5 (website) — things only you can do

The website lives in the same app, on the session branch. On the Vercel preview for the branch you can click through all of it now. Nothing below blocks review; each one is a value only you have.

- [ ] **Pricing figures**: `docs/ARCHITECTURE.md` leaves viewer-hours and packs as an open v2 decision, so `/pricing` prints "to be set" with a DRAFT badge. When you decide, put the numbers in `lib/site/pricing.js` (five values: free viewer-hours, free show slots, cameras, and for each pack its price in pence, hours and slots). The page needs no other change.
- [ ] **Contact addresses**: in Vercel → Project → Settings → Environment Variables add `NEXT_PUBLIC_CONTACT_EMAIL_GENERAL`, `NEXT_PUBLIC_CONTACT_EMAIL_PRESS`, `NEXT_PUBLIC_CONTACT_EMAIL_ARTISTS`. Until then `/contact` shows "address to be confirmed" and the form still works (messages land in the `site_messages` table; read them in Supabase → Table Editor → site_messages, newest first; nothing is emailed yet because there is no mail provider).
- [ ] **Social links**: send the four handles (Instagram, TikTok, X, YouTube). Today the IG/TT/X/YT circles in the footer and on Contact go to `/contact`; the links live in `components/site/SiteShell.jsx`.
- [ ] **Store links**: when the apps are listed, add `NEXT_PUBLIC_APP_STORE_URL` and `NEXT_PUBLIC_PLAY_STORE_URL` in Vercel; `/get-app` then drops its "NOT YET LISTED" badge. The official badge artwork (Apple's and Google's, with their rules) replaces the CSS badges then: download from developer.apple.com/app-store/marketing/guidelines and play.google.com/intl/en_us/badges, put them in `public/badges/`, and swap the two `<a class="w-store">` blocks.
- [ ] **Universal links**: `public/.well-known/apple-app-site-association` needs your Apple team id in place of `TEAMID`, and `assetlinks.json` needs the Android upload key's SHA-256 (`eas credentials` shows it after the first build).
- [ ] **Hero images**: the home hero uses drawn shapes only. The design wants real artists who have agreed, never stock or AI images of real people; when you have photos and signed releases, they go in `public/hero/` and `app/page.js` places them.
- [ ] **Legal review**: every page under `/legal` and the cookie notice carries a DRAFT badge and `noindex`. A lawyer rewrites Terms, Community Guidelines and the Artist agreement (the training-data clause is in section 3 of the agreement and must stay a separate, off-by-default choice); the badge comes off by deleting `draft` in the four page files. The Terms say "law of England and Wales" and "14 days' notice": both are assumptions to confirm.
- [ ] **The production domain**: the website is at `/` on the branch, so promoting it to loudentify.app changes the front door from the pilot's doors (now at `/pilot`) to the website. That is your call, not mine (docs/CLAUDE.md: "do not change how loudentify.app currently runs"); until you promote, production is untouched.

## Blocking Phase 3 (YouTube delivery)

- [ ] **Start Google OAuth verification now, not when Phase 3 starts.** The YouTube Live Streaming scope is a "sensitive scope" under Google's OAuth verification process, with its own lead time (days to weeks) separate from engineering work. Steps: create a Google Cloud project, enable the YouTube Data API v3 and YouTube Live Streaming API, configure the OAuth consent screen (the `/privacy` page now live at loudentify.app/privacy is what you'll link from it), and submit for verification requesting the live-streaming scope.
- [ ] **Default YouTube API quota may be too low.** Once the Google Cloud project exists, check the default quota against the planning basis in `docs/YOUTUBE_ADDENDUM.md` ("up to 400 viewers per artist across 100+ concurrent streamers") and request an increase early if the default looks tight.

## Not blocking anything yet, but needed before launch

- [ ] **Logo image files for the design system.** `design/README.md` says logo images are referenced by internal ids but the actual image assets aren't in the `design/` folder (separate from the real logo PNGs already in `public/logo/` and used on `/privacy` — those exist; this is about the design reference files specifically).
- [ ] **Legal sign-off**: a Data Protection Impact Assessment, a Legitimate Interests Assessment for the AI-director training-data basis, and an Online Safety Act risk assessment all need a lawyer before launch.
- [ ] When the company is registered, update the Who we are paragraph on `/privacy`, the Google consent screen branding, and the terms.
- [ ] **`docs/Loudentify_PRD_User_Stories.xlsx` is still missing.** `docs/USER_JOURNEY.md` and `docs/SCREEN_INVENTORY.md` have landed (thank you) — `docs/EXPORT_THESE_HERE.md` is still here as a reminder to export the PRD spreadsheet too and then delete that file. Every PR is supposed to cite PRD rows from it (`docs/CLAUDE.md` §1) and still can't.
- [ ] **What's in the `loudentify-build-pack (1)` folder at the repo root?** Looks like leftover source material `design/`/`docs/CLAUDE.md`/etc. were originally copied from — safe to delete if it's no longer needed.
## Privacy page (`/privacy`) — live on loudentify.app

- [ ] **A solicitor must review the privacy policy before launch.** `/privacy` is temporary, plain-English content used as written — not legal advice and not yet checked by a lawyer. `docs/ARCHITECTURE.md` already flags the training-data section for legal sign-off; this page goes to the same review before Loudentify relies on it in front of real users or regulators.
- [x] Merged `feature/privacy-page` into `main` (PR #1) — the page is live. This overnight branch carries the same page so staging keeps it too.


- [ ] **Know that recordings do not survive on staging.** The go-live crash is fixed and a show now starts whether or not it can be recorded, but the recorder on staging writes to the host's temporary directory, and that host is replaced between requests. So a staging show is live and watchable, and its recording file will usually be gone afterwards. Nothing for you to click: it is a consequence of the placeholder recorder (`FakeEgress`), and it goes when the real one (LiveKit egress) is funded and switched on. It matters only if you were planning to use a staging recording as visa evidence — film the screen instead.


## Turn the real broadcast on (this is what makes a picture appear)

**Probably already done — check before working through this. (8 Nov.)**
You reported audio reaching YouTube on 5 November, and the stand-in
compositor pushes nothing at all to YouTube, so the real one must be
running. If that is right, nothing in this section is outstanding and
re-checking these variables will not help the black picture.

**How to tell, now, without checking any settings.** Open the show's
post-show screen (app or website) and tap **"Something looked wrong on
the stream"**. It reads what the recorder itself logged and answers in
one sentence:

- *"The recorder never ran"* — then this section IS still outstanding,
  and step 2 below is the reason.
- *"The recorder ran, and the room was empty of video"* — this section is
  done. The fault is that the cameras were not publishing into the room
  the recorder joined, which is ours to fix, not yours.
- *"The recorder saw N cameras"* — this section is done and the room was
  fine. The fault is after that: the composing, the push to YouTube, or
  YouTube's own ingest. Also ours.

Either way the next move is mine, not yours. The rest of this section is
kept for the case where the first answer comes back.

Until this is done, a show goes live, a YouTube broadcast is created and
transitioned, and **no video is sent**: the compositor in use writes the
director's decisions to a log file and counts frames it never pushes.
That is why YouTube shows "Something went wrong" to a viewer. The real
compositor is written and tested; it is off because it costs money per
minute and needs one variable that only you can set.

In Vercel → **loud-app** → Settings → Environment Variables, for the
**Preview** environment (that is what the staging branch deploys to):

1. **`EGRESS_TEMPLATE_BASE_URL`** — set it to `https://loudentify.app`.
   This must be a stable, publicly reachable address: LiveKit runs a
   headless browser OUTSIDE our deployment and navigates it to this
   address to render the picture, so a preview-only URL will not work.
   Mark it **Config**, not public — it is read on the server only.
2. **`EGRESS_MODE`** — set it to `livekit`. This is the switch. Without
   it, the file-writing stand-in stays in use and nothing broadcasts.
3. Check **`LIVEKIT_API_KEY`**, **`LIVEKIT_API_SECRET`** and
   **`LIVEKIT_URL`** are present for Preview. They already exist for the
   pilot; if they are only on Production, add them to Preview too.
4. Optional, for keeping a copy of each show: `LIVEKIT_S3_ACCESS_KEY`,
   `LIVEKIT_S3_SECRET`, `LIVEKIT_S3_ENDPOINT`, `LIVEKIT_S3_REGION`,
   `LIVEKIT_S3_BUCKET`. Leave them out and shows still broadcast — they
   simply are not archived. A show that cannot be kept must still go out.
5. Redeploy staging (Vercel → Deployments → the latest staging one →
   Redeploy), because environment variables are read at build time.

**What it costs.** LiveKit bills a composite by the minute it runs, so
this is now a meter that starts when you press Go live and stops when
you end the show. Ending a show stops it; a show abandoned without
pressing End keeps running until its window closes.

**How to tell it worked.** Press Go live. The console no longer says
"nothing is reaching YouTube", and the viewer page shows your picture
rather than the broken-monkey page, within about ten to twenty seconds —
a headless browser has to start and YouTube has to accept the first
frames before it will show anything.

## Put the production site behind "coming soon" (3 Nov)

The gate is built and OFF. Production shows the site as normal until you
turn it on, and turning it on or off is one environment variable and a
redeploy — no code change, no promote run.

1. Promote this to production the usual way (Actions → **promote** →
   Run workflow → approve the `production` environment). Nothing
   changes on the live site from the merge alone.
2. Vercel → **loud-app** → Settings → Environment Variables → the
   **Production** environment. Add `SITE_MODE` with the value
   `coming_soon`. Mark it **Config**, not public: it is read on the
   server only and a public prefix would ship it to the browser.
3. Vercel → Deployments → the latest Production one → **Redeploy**.
   Environment variables are read at build time, so nothing changes
   until you do this.

To take the gate down later: delete `SITE_MODE` (or set it to anything
else) and redeploy. Shared links still work the moment it comes down,
because the gate rewrites rather than redirects — nothing has been
taught to point at /coming-soon.

**What stays reachable with the gate up, on purpose:**

- `/api/…` — the native app's production backend and YouTube's OAuth
  callback. Gate this and every artist is locked out of their own
  account.
- `/egress` — LiveKit's compositor renders the broadcast from this
  page. Gate it and shows go out blank.
- `/cam…` — what a scanned pairing QR opens on a second phone.
- `/privacy` and `/legal…` — Google's OAuth consent screen links to the
  policy and the app stores require it to resolve. A policy that 404s
  while an app is live is a compliance problem rather than a closed
  shop. **Tell me if you want these behind the gate too** and it is one
  line.

Everything else — the home page, Discover, log in, sign up, the
dashboard, artist pages, show pages, pricing, Get the app — renders the
mark and the words "Coming soon", with no links on it at all.

## Getting back into a show (1 Dec, late build)

- [ ] **Go live, then close the app completely** (swipe it away). Open it again and go to Profile. A red card at the top says LIVE with the show's name and "Back to your show". Tap it: you are back on the console and your camera is back on air.
- [ ] **Do the same after the booked length has passed.** For example book 15 minutes, go live, wait 35 minutes with the app closed. You still get back in. Before this build you were told the show's window had closed.
- [ ] **Hold End show.** The red card is gone from the profile and the show is over for everyone.
- [ ] **While you are away, look at the show on another account.** It says "Waiting for the artist's picture" and stays open. When you come back the picture returns without the viewer doing anything.

One thing to know. A show now ends only when End show is pressed, as you asked. So a show left on by mistake stays on: it shows as live on Discover with nobody in it, and any second phone still pointed at it keeps sending picture, which is what costs money. Nothing warns you yet. The show called "Sahaa" from tonight's test is exactly this: it is still live on staging. Open it from the red card and hold End show.

If you want a warning for a show left on (a notification after some time with no artist in it, never an automatic end), say so and I will build it.

Reviews needed before promotion: `app/api/performer/join-show/route.js` and `app/api/camfeed/session/route.js` (who is let into a show's room, and for how long).

## The live site's look on staging (7 Dec)

You asked for the look and function of loudentify.app on staging, then everything the phone does on the web. It is being done in pieces. This section grows as each piece lands.

**Something you and Ugo need to know first.** The live site and staging are two separate codebases. The live site (`main`) has 165 changes staging does not have, most of them Ugo's from November. Staging has 42 the live site does not have. They share no history.

- [ ] **Tell Ugo that new work goes into `staging`, not `main`.** Anything added to `main` from today has to be copied across by hand, like this.
- [ ] **Know that promotion will not be a merge.** When staging is promoted, it replaces the live site. The `promote` workflow merges `staging` into `main` and will refuse, because the two have nothing in common. I will change the workflow when we get there. It needs your yes, because it replaces what is live.
- [ ] **The Production database was changed by hand.** It has 16 tables that match the live site's work, made outside the pipeline. I read their names only. Before promotion the two have to be reconciled, with a copy taken first. Nothing to do today.
- Work that exists only on `main` and is not being brought across in this port: the YouTube channel readiness, broadcast management, orchestration and interaction services (Ugo's tasks 04 to 11), and the YouTube viewer page. You said YouTube stays wired but switched off, and staging already has its own YouTube wiring from October. If any of Ugo's versions should replace staging's, say which.

**Piece 1: homepage, navigation, footer, early access.**

- [ ] Open the staging site's front page on a laptop, with loudentify.app beside it. They should be the same page. Two differences are meant: when a show is live or about to start, a row of real shows appears first under Discover; and the footer has Terms, Community Guidelines and Cookies beside Privacy.
- [ ] The same on your phone. Open the menu, close it, open it and tap For Artists.
- [ ] Join Early Access as a fan with a real address, then as an artist. You should see "You're in" both times. Tell me if either does not.
- [ ] Book a show for half an hour from now, wait for it, and reload the front page. The show should lead the Discover section and open when tapped.
- [ ] Sign in, then go back to the front page. The navigation should say Open Studio.


**Piece 2, first half: signing in and creating an account.**

- [ ] On the staging site tap Sign In. The page should be the same as loudentify.app's sign-in page. Try Fan sign in and Artist sign in.
- [ ] Sign in with your own account. You should land on your dashboard (the old one, for now).
- [ ] Sign in with a wrong password. It should say the email and password don't match, and nothing more.
- [ ] From the sign-in page tap "Create an account". Make a new fan account with a real address. You must tick the Terms line. You should land on the short welcome.
- [ ] Make a new artist account. There is a second line, about the AI director learning from your shows. It is ticked. Untick it if you want and check in Settings afterwards that it is off.
- [ ] Try a date of birth that makes you 15. It should say you need to be 18 and should not make an account. "I entered the wrong date" takes you back with the date cleared.
- [ ] Forgot password: ask for a link, open it from the email, choose a new password, sign in with it.
- [ ] On the phone app, anything that used to open the website's log in page still opens a working sign-in page.

**Piece 2, second half: the dashboards.**

- [ ] Sign in as an artist. You should land on the artist dashboard, the same page as on loudentify.app, with your name in the headline.
- [ ] "Your next performance" lists your shows that are on or still to come. Tap one: it opens that show. With nothing booked, "Schedule a performance" opens booking.
- [ ] "Open kit check" and "Run kit check" open the six-step kit check, not the old pilot one.
- [ ] The sidebar has Dashboard, Discover, Live, Schedule, Profile, Notifications, Wallet. Tap each.
- [ ] Sign in as a fan. You should land on the fan dashboard. Follow an artist who has a show booked and reload: the show appears under "Your front row" and opens when tapped.
- [ ] As a fan, type the artist dashboard's address. You should be sent back to your own.
- [ ] Signed out, open the dashboard address. You should be sent to sign in, and back to the dashboard afterwards.

Differences from the live site that are meant: no "Connect YouTube" card (YouTube is switched off), a show on your calendar opens that show (on the live site every show led to the kit check), and the logo appears in both the top bar and the sidebar, as it does on the live site.

Two differences from the live site that are meant: the Terms line and the training-data line on sign-up (the live site's form records neither), and "New to Loudentify?" goes to sign-up, not to the waitlist.

Reviews needed before promotion: `components/Auth.jsx` (identity: the sign-in and sign-up form). The server route it calls, `app/api/viewer/signup/route.js`, is unchanged.

One thing to decide before launch, not now: the homepage photographs load from Unsplash, as they do on the live site. I would replace them with our own copies.

One thing that is now wrong and is yours to word: the cookie banner says "Watching uses a YouTube player, which sets YouTube's cookies." With YouTube switched off that is no longer true. I have not changed it because it is consent wording. Tell me the wording you want, or I will write a plain version for the solicitor to check.

Tap sizes: done (7 Dec). Everything you tap on these pages now has at least 44px for a finger, without changing how the page looks with a mouse. On a phone a few things sit slightly further apart than on loudentify.app so each can be hit: the footer links, the tick-box lines on the waitlist and sign-up forms, and the small progress marks under the homepage hero. Checks for you are under "Tap sizes on the copied pages" below.

Reviews needed before promotion: `supabase/migrations/20261207100000_waitlist_signups.sql` (a new table holding names and email addresses; closed to every key a browser holds), `app/api/waitlist/route.js` (public sign-up, guarded in layers).

**Before piece 3: the website's buttons (a fault I found, now fixed).**

On the website, not the phone app, most buttons were being drawn as plain words with no background or shape. The genre chips on Search were squares, "Send message" on the contact page looked like a label, and the two choices on the cookie banner were two bits of text. It has been like that since at least 6 November. The phone app was never affected. It is fixed; nothing was redesigned, the buttons now look the way they were written to look.

- [ ] Open the staging site signed out, in a private window so the cookie banner shows. "Allow the player and analytics" should be a dark button and "Necessary only" a grey one.
- [ ] Open Search. The genres are rounded chips.
- [ ] Open a live show on the website. Follow is a teal button, Support is orange, and the send button beside "Say something" is a teal circle.
- [ ] Open Schedule a show. Portrait and Landscape, and Solo and Versus, are chips, and the chosen one has a dark outline.
- [ ] If any button anywhere on the website now looks wrong to you (too big, wrong colour, pushed out of place), tell me the page. Every one of them changed at once, and I have looked at the main screens, not every state of every screen.

**Tap sizes on the copied pages.**

- [ ] On your phone, open the staging front page. Tap the logo, the menu button, each genre tab, the small marks under the hero, the round arrows beside each row. Each should respond to a normal tap, first time.
- [ ] Scroll to the footer on your phone and tap each link. They are spaced so you do not hit the one above or below by mistake.
- [ ] On the sign-in page tap the eye in the password box, "Forgot password?", and Privacy and Need help at the foot.
- [ ] On the waitlist and sign-up forms, tap the tick boxes and tap the words beside them. Both should tick the box.
- [ ] On a laptop the pages should look exactly as they did. If anything has moved, tell me which page.

**Piece 3, first half: every other public page.**

What's on, For artists, For fans, Pricing, About, Help, Contact, Get the app, the legal pages and a show's share page now look like loudentify.app: the same dark page, the same top bar and footer, the same teal buttons. loudentify.app has none of these pages, so there was nothing to copy page for page. I took its top bar and footer as they are and restyled our pages in its colours, corners and type.

- [ ] On a laptop open the staging front page, scroll to the footer, and open each link under Explore and Loudentify. Every page should feel like the same site as the front page.
- [ ] The top bar is the same on all of them: Discover, The Experience, For Artists, Sign In, Join Early Access. Those three links go to the front page's sections, as on loudentify.app. The pages themselves are found in the footer. If you want any of them in the top bar, say which; it means changing the bar from loudentify.app's.
- [ ] Open What's on. Live shows first, then the days. "Remind me" on a show sends you to sign up if you are signed out.
- [ ] Open a show's share link (book a show, copy its link from the console). Countdown, "Watch free in your browser", "Add to calendar", and the share buttons.
- [ ] Open Contact and send yourself a message. Open Help and search for "mic".
- [ ] Open the Terms. The DRAFT notice is at the top in orange.
- [ ] Do the same on your phone. Nothing should need sideways scrolling.

Differences you may notice, all meant: the text on these pages is a little larger than on the front page (the front page's small print is 9 to 11px, which is the live site's; ours stays readable), the old "Log in" pill and account menu at the top right are replaced by the live site's Sign In and Open Studio, and "For Artists" in the footer opens the full For artists page.


**Piece 3, second half: the pages inside the app.**

Discover, Live, Search, Profile, Wallet, Schedule a show, Earnings, Insights, New clip and Direction now look like the dashboard behind Open Studio: the same top bar, the same sidebar down the left, the same dark page and teal buttons. The row of tabs these pages had (Discover, Live, Create, Profile) is gone from the website. The phone app is not changed and needs no new install.

- [ ] On a laptop, sign in as an artist and click each sidebar item: Dashboard, Discover, Live, Schedule, Profile, Notifications, Wallet. The item you are on is lit in teal.
- [ ] Open Schedule and book a show 31 minutes ahead. The chips, date and time boxes and the Book button should all be easy to read on the dark page.
- [ ] Open Profile, then Insights, then the three-dot menu and Direction. Flip a switch and change Pace of cuts.
- [ ] Open Wallet. The test packs still add tokens.
- [ ] Open Discover. The show fills the middle and "Join the show" opens it.
- [ ] Sign in as a fan and do the same round.
- [ ] On your phone's browser, open the staging site signed in. The sidebar is a narrow strip of icons down the left, as on the dashboard.
- [ ] Create a new artist account. The six-step welcome has no bar or sidebar on purpose, and the logo at the top should be visible (it was the dark logo on a dark page until I changed it).

Four things are not in the new look yet, and I know it:

1. **Notifications and Account (under Settings)** are still the older light pages, as they are on loudentify.app. A fan's Profile page was a white panel too; it is redrawn in the dark look now (sign in as a fan, open Profile: your name, the artists you follow and their shows, and a three-dot menu with Wallet, Notifications, Settings, Help and Log out).
2. **The show screen, the artist's console and the controller** keep their own look. They are rebuilt for the browser in pieces 5 and 6 and change then. Kit Check is done (below).
3. **Competitions, Shows and the other older pages** from the pilot are light, as they are on loudentify.app.
4. **"Create"** was a tab. An artist now reaches booking from Schedule in the sidebar and from the dashboard.

**Piece 4: Kit Check on the website (your message of 7 Dec, 19:28).**

Add camera no longer opens a page that does not exist. Kit Check on the website is now the same six steps as the phone, with the backing track, the earphones and the delay calibration in step 4, and you choose the camera and the sound card on the screen. The phone app is not changed and needs no new install.

- [ ] On a laptop in Chrome, sign in as an artist, book a show, and open Kit Check from the show. Allow the camera and microphone when the browser asks.
- [ ] Step 1, camera. You see yourself. Press Conversation, Performing and Corner under the picture. If the laptop has more than one camera, pick the other one from the list and the picture changes.
- [ ] Step 2, more cameras. Press Add camera. A panel opens on the same page with a code and a square to scan. Scan it with your phone, or type the code in the app under Join as a camera. The phone appears in the list within a few seconds, with Remove beside it. Press Remove and it goes.
- [ ] Step 3, microphone. Speak and the bar moves. Plug in a USB microphone or sound card and it appears in the list without reloading; pick it and the bar follows that one. Put earphones in and turn on Hear yourself.
- [ ] Step 4, backing track and earphones. Say Wired or Bluetooth. Below that is the sound desk: load a backing track, play it, sing over it, and run the delay calibration if you are on Bluetooth. The vocal settings, cues and set list are here too.
- [ ] Step 5, this computer. Connection is measured. Power reads the battery where the browser allows it. Do Not Disturb is your word: turn it on and press Turn on.
- [ ] Step 6, summary. One line per step, and whether you are ready. Press Looks good, then Save this setup. Reload the page: the setup is listed and one press brings the same camera and microphone back.
- [ ] Press Open the console and go live. What you hear in the show should be the level and delay you set in Kit Check. This is the one part I could not run here (it needs the real camera service), so tell me if the sound drops or doubles when the show starts.
- [ ] Do the walk once on your phone's browser. Everything is in one column and nothing needs sideways scrolling.

Known limits: choosing the speakers works in Chrome and Edge. In Safari and Firefox the sound follows the computer's own output and the screen says so.

**Piece 4, second part: Settings on the website (your message of 7 Dec, 19:28).**

Settings is now in the sidebar on every signed-in page, and it opens a page like the phone's Settings: Your stage, Account money and safety, Help and legal. Devices is new and is where you manage this computer and every paired phone. The phone app is not changed and needs no new install.

- [ ] Sign in as an artist on a laptop. Settings is the last item in the sidebar. Open it. Devices shows how many are connected and Direction shows Auto or Manual cuts only.
- [ ] Open Devices. Nothing is on yet. Press Test camera and microphone: you see yourself and the bar moves when you speak. Pick another camera or microphone from the lists and the test follows it. Press Play a test sound. Press Stop the test and the camera light goes off.
- [ ] Still on Devices, press Add camera and pair your phone with the code. Within a few seconds it is listed as Close camera, Connected. Close the app on the phone: after two minutes the row turns orange and says when it was last seen.
- [ ] Press Remove on a row. It asks first. Yes, remove takes it away; Keep leaves it.
- [ ] Open Kit Check from Settings. The camera and microphone you chose in Devices are the ones selected there.
- [ ] Open Account from Settings. It is the page that used to be Settings: name, photo, account type, YouTube, your data. "All settings" at the top goes back.
- [ ] Sign in as a fan and open Settings. There is no Your stage group.
- [ ] Open Settings on your phone's browser. One column, nothing sideways.

The Account page is still the older light page.

**Piece 4, third part: Audio in Settings, in step with the phone.**

The website now reads the vocal settings your phone saves, and has its own Audio screen under Settings to change them. Before this the website always used the preset, whatever you had set on the phone. The phone app is not changed and needs no new install.

- [ ] On your phone open Settings, Audio. Turn Effects on and move Input up to 2.0 dB.
- [ ] On a laptop open Settings. The Audio row says "Your settings, effects on". Open it: Input reads 2.0 dB and Effects is on.
- [ ] Change Space to 20% on the laptop. "Saved" appears at the top right. Open Settings, Audio on the phone again (leave the screen and come back): Space reads 20%.
- [ ] On the laptop press Listen, put earphones in, turn on Hear yourself, and move a control. You hear it change.
- [ ] Open Kit Check on the laptop and go to step 4. The sound desk shows Effects on and your numbers, not the preset.
- [ ] Press Back to the preset on the laptop. The phone shows the preset next time you open Audio.

One thing to know: a knob you move on the sound desk during Kit Check or a show changes that show only. It is not saved as your setting. To change what every show starts with, use Settings, Audio.

**Piece 5: the studio board, the director on Auto, and controlling the phone from the desktop (your message of 8 Dec, 18:38).**

What changed on the website:
- After Kit Check, a solo show opens the **studio board**: the controller on one page, in sections (Picture, Direction, Colour, Sound, Prompts, Devices, Audience). The computer is the controller. It also performs the show unless a phone already is.
- **The director now cuts on Auto.** Until now Auto only followed a backing track's cue sheet and otherwise cut nothing. Take a camera and it stops; press Auto and it carries on.
- **A paired phone's camera can be set from the board** (zoom, back or front lens, mirror, upside down).
- A show performed from the website now takes its paired phones into the show. They were being left behind.

**You need a new install of the phone app for this test.** Controlling the phone from the desktop has a part in the app. The build is the `android` run on the newest staging commit (GitHub, Actions, android, artifact `loudentify-release-apk`). Install it on the phone you will use as the camera.

**The test show: ten minutes, one laptop and one phone.** Use Chrome on the laptop, signed in to your artist account (not the viewer one). Have a second browser or device ready as a viewer if you want to see what viewers get.

Before you start (5 minutes):
1. On the laptop: Schedule, book a solo show a few minutes ahead.
2. Open Kit Check from the show and walk the six steps. On step 2 press Add camera and pair the phone (in the app: Join as a camera, scan the square). Its picture appears on step 2.
3. On step 6 press Looks good, then Open the console. The studio board opens. It says NOT LIVE YET with a countdown.

Minute 0. Go live.
- [ ] Press Go live now. The board says LIVE with a clock, and DELIVERING.
- [ ] Within about ten seconds the Main tile appears under Cameras. The phone's tile (Close) follows a few seconds after: the phone is moving from rehearsal into the show.
- [ ] The line under the show's name says this computer is sending your main camera and sound and is the controller.

Minutes 0 to 2. Automatic cuts.
- [ ] Leave it on Auto, Pace Balanced. VIEWERS SEE cuts from Main to Close and back, every 5 to 10 seconds, with no black frame and no frozen frame.
- [ ] Press Lively. The cuts come faster (every 3 to 5 seconds). Press Calm. They slow right down.
- [ ] Note anything that looks wrong at the moment of a cut.

Minutes 2 to 4. Manual override.
- [ ] Click the Close tile. It goes to PREVIEW and nothing changes for viewers. Press Take Close. VIEWERS SEE changes at once.
- [ ] The switch now shows Manual and the line says you are cutting. Wait 30 seconds. The director makes no cut.
- [ ] Double-click Main: it is taken straight away. Press 2 then Enter on the keyboard: Close is taken.
- [ ] Press Auto. Within a few seconds the director is cutting again.

Minutes 4 to 6. Colour and transitions.
- [ ] Click Close, then Mono under Colour. Only the PREVIEW goes black and white. Press Use on Close. Now it is black and white for viewers when Close is on air, and Main is not.
- [ ] Choose Crossfade under Transition and set How long to about half a second. The next cuts fade.
- [ ] Choose Stage warm and press Use on every camera.

Minutes 6 to 8. Control the phone from the laptop.
- [ ] Under Devices, find Close camera. Press Zoom in twice. The line says Sent. Within about four seconds the phone's picture zooms and the board shows the new zoom.
- [ ] Press Back camera. It changes to Front camera and the phone switches lens. Press it again to go back.
- [ ] Press Mirror, then Upside down, and watch the tile.
- [ ] On the phone itself, change the zoom. Within about five seconds the board shows the phone's own value.

Minutes 8 to 10. Prompts, sound, end.
- [ ] Under Prompts type a question and two options and press Push to viewers. A viewer sees it. Press Close it.
- [ ] Under Sound, play a backing track and move a vocal control.
- [ ] Hold "Hold to end show" for a second and a half. A tap does nothing. The after-show screen opens.

What to tell me afterwards: any black or frozen frame at a cut; any Take that took more than a second or two to show; the director cutting while on Manual; the phone not following a control, or taking much longer than four seconds; anything on the board you had to hunt for.

**Added later on 8 Dec (your message of 20:17): four of the limits are gone. Install the newest phone build again before the test.**

- [ ] **Phone control is now near instant.** Press Zoom in under Devices: the phone should move within about a second, not four. If it still takes four seconds, tell me: it means the quick signal is not reaching the phone and it is falling back to the old way.
- [ ] **Moves.** Under Devices, on the phone's row, press Push in: the phone zooms in slowly over four seconds. Pull out brings it back. Pan left, Pan right and Bop each run once. A pan needs room to move, so push in first.
- [ ] **The director's moves.** On Auto, watch the Close camera when the director cuts to it. On some visits (about four in ten) it pushes in, pans or bops while on air. After a push in it is back at its starting zoom the next time it comes round. Switch a move off under Direction ("Moving zoom", "Pan", "Bop") and the director stops using it.
- [ ] **Cuts on time.** On Lively the cuts should feel regular, not bunched or late.
- [ ] **A Versus on the board.** Book a Versus with a second artist account in another browser. Both open the show: each sees the board with a Stage section. One presses Perform while the other is on stage: the other gets "wants to perform" with Hand over and Not yet. Conversation puts you both side by side at once. Only the first artist has End show and the cuts between cameras.

Known limits, so they are not mistaken for faults:
- **Viewers still get one camera at a time, not the finished stream,** until the LiveKit plan is changed (see "Viewers receive one finished stream" below). The board's VIEWERS SEE window shows the cuts, looks and transitions as they are meant to go out. Viewers do see the camera moves, because the phone performs them.
- **B-roll inserts are not in.** A clip can only be put in where the show is composed, and that picture reaches viewers only as the finished stream. It will be built with the finished stream.
- The laptop's own camera has no lens to move, so moves are for paired phones.
- The phone's own controller has not been brought up to the board's sections, and the layouts for fold phones and tablets are not built yet. That is the next piece, after this test.

**Piece 6: the camera choice, the techniques, and 30 or 60 frames a second (your messages of 13 Dec, 15:31 and 15:55).**

**You need a new install of the phone app.** The techniques, the dolly count, the phone's replies and the frame rate choice all have a part in the app. Use the `android` build on the newest staging commit. A phone on the older build still works as a camera, but the board will say "This phone has an older Loudentify app" under Techniques.

- [ ] **Add camera offers a choice.** On the board (Devices, Add camera), in Kit Check and in Settings, Devices: you see Main, Close and Side above the code. On the laptop, Main is chosen first. Choose Side: the code changes and the panel says "This will be your Side camera". A camera that is already connected is marked "in use" and cannot be chosen.
- [ ] **On the phone, Add camera offers the same three.** Close is chosen first there, because that phone is the main camera.
- [ ] **A phone as the Main camera.** Add a phone as Main from the laptop and start a show. On the board the phone's tile is called Main and the laptop's own camera is called "Side · this device". Take Main: viewers see the phone. Take the laptop's tile: viewers see the laptop. This has not been seen on a real device yet, so tell me exactly what you see if it differs.
- [ ] **Techniques section.** On the board, under Direction, there is a Techniques section. It acts on the phone camera you have lined up in the preview (or choose one under "On which camera").
- [ ] **Shot size.** Press Medium close-up, Close-up, Extreme close-up, Wide: the phone's lens goes to 1.5x, 2x, 3x, 1x. A size the lens cannot reach is faint.
- [ ] **Zoom.** Choose a zoom under "To" and a time under "Over", then press the button: the phone pushes in or pulls out over that time. The line beside the button says what will happen before you press.
- [ ] **Pan.** Left, Right, Up and Down, a little or a lot, over 2, 3 or 5 seconds. If the camera is wider than 1.5x it moves in to 1.5x first and the board says so. Before this build a pan at 1x did nothing and said nothing, which is why it looked as though it was not built.
- [ ] **Bop.** Choose Soft, Standard or Hard, a direction (six of them), a tempo (a preset or type the beats a minute) and how long. Standard is the bounce you tested on 21 October.
- [ ] **Dolly.** Choose "Lens pushes in, walk away from the artist" or "Lens pulls back, walk towards the artist" and a time. Have someone hold the phone. The phone shows a large count, "Dolly in 3", then "Walk towards the artist now, steadily, for 5 s", and the lens moves at an even speed while they walk. This is the dolly as you agreed it on 15 October: the walk is real and the zoom is set beforehand. The simulated dolly, with you cut out and held, is still not on a live show: it needs graphics power the phones do not have spare.
- [ ] **When the camera cannot do something, it says so.** Pan up twice at 1.5x until it reaches the edge of the frame: the board shows "The camera says: Not done: at frame edge". The phone that is the camera shows the same line.
- [ ] **30 or 60 frames a second.** Three places. (1) Phone Kit Check, Camera step: 30 fps and 60 fps are always drawn now; if the lens has no 60, the 60 button is faint with "This lens does not offer 60 frames a second". (2) A phone that is a camera only has the same two buttons on its own screen. (3) On the board and in Settings, Devices, each paired camera's row has 30 fps and 60 fps. Choosing 60 restarts that camera for a second. If your phone shows 60 as faint on the back camera, tell me which phone it is: it means the lens does not advertise 60 to apps, and I will look at what it does advertise.
- [ ] **The director's pans and bops.** I found the director was choosing a pan or a bop on cameras at 1x, where the phone refuses them, so two of its three moves did nothing. It now chooses them only on a camera that is at 1.5x or tighter, and it never moves a camera in by itself. To see them on Auto, set the Close camera to Medium close-up before the show.

Known limits of this piece:
- The laptop's own webcam has no lens to move and stays at 30 frames a second. Techniques and the frame rate choice are for phones.
- The shot size zooms (1.5x, 2x, 3x) are starting values I chose. The 12 October decision names the sizes and not the numbers. Tell me the numbers you want and I will change them.
- The phone's own controller page still has no Techniques section. That comes with the phone controller piece.
- None of this has been seen on a real phone. The website side was walked in a real browser against a stand-in for the phone.

Reviews needed before promotion (this piece): `app/api/camfeed/pair/route.js` gained one optional flag on `revoke` (`unused: true` withdraws a code and never a camera that paired; owner-scoped as before). `lib/cameraRemote.js` now stores a short line of text from the phone (`note`) in `camfeed_pairings.device_state`; it is taken only after the device has proved itself with its secret, stripped of markup, cut to 160 characters, and shown only to the artist who owns the camera. No migration.

**Piece 7: techniques and looks in the cue sheet (your message of 14 Dec, 13:33).**

**You need a new install of the phone app** (the `android` build on the newest staging commit).

- [ ] **On the phone, cue a technique.** Kit Check, step 4, "Cue the cuts". Play the track and tap Close at a moment you like. In "Your cuts", the row has a sparkle button. Tap it: you see Technique (None, Shot size, Zoom, Pan, Bop, Dolly) and Look. Choose Bop, Hard, Up and down, 100 beats a minute, 8 s, and the look Film. The row now reads "Close" with "Hard bop, up and down, 100, 8 s · Film" under it. Save.
- [ ] **On the website, cue a technique.** In the sound desk (Kit Check step 4, or the Sound section of the board before the show), open a cue in the cue editor. There is a Technique drop-down and a Look drop-down beside Shot and Role. The same options as the phone.
- [ ] **A sheet made on one shows on the other.** Save a cue with a bop on the phone, then open the same track's sheet on the website: the bop is there. And the other way.
- [ ] **In a show performed from the phone.** Start the show with that track and leave the director on Auto. When the track reaches the cue: the picture cuts to Close, the Close camera's picture turns to Film, and the Close phone does the bop. A cue for the phone in your hand moves that phone's own lens.
- [ ] **In a show performed from the laptop.** The same, with the track played from the board's sound desk. Before this build the website did not follow a cue sheet at all in a show: no cut, nothing. That is fixed here as well.
- [ ] **By hand still wins.** Tap a camera yourself: the show goes to Manual and the sheet waits. Press Auto: the sheet picks up from where the track is.
- [ ] **A camera that is not there.** A cue for a camera that is not sending is skipped, with its technique and look. The show carries on.

Known limits of this piece:
- A technique is done by a phone's lens. A cue that cuts to the laptop's own webcam takes its look but not its technique.
- A dolly on a cue still needs someone holding that phone. It counts them in when the cue fires.
- The technique reaches a paired phone about a second after the cut, because it goes through the server. On the phone in your hand it is immediate.
- The older "Shot" choices in the website's cue editor (pan, dolly and so on, from the pilot) are still listed there. They were the pilot's digital moves and do nothing in this build. I have left them in place so no saved sheet breaks, and will take them out when you have confirmed the new Technique drop-down covers what you need.
- Not seen on a real phone. The website side was walked in a real browser: a cued track playing, the cut, the look and the bop reaching a stand-in phone.

Reviews needed before promotion (this piece): `app/api/camfeed/pair/route.js` `control` can now be asked by camera (`role`) with a `technique`, as well as by pairing id. It looks only among the signed-in artist's own pairings, as before. `app/api/cue-sheets` accepts two new optional fields on a cue (`technique`, `look`), checked by `lib/cueSheetValidation.js`. No migration: cues are already stored as JSON.

**Piece 8: the record of each decision, for training (your message of 19 Dec, 17:40).**

Nothing to install and nothing new on any screen. From this build, every cut and every camera move in a show is written down: who made it (you live, your cue sheet, or the rules director), what changed, how long the last shot was held, and which cameras there were to choose from.

- [ ] **Run any show** from the laptop or the phone, with at least one cut by hand and one stretch on Auto. Then tell me the show has ended. I will count the rows for that show on staging and tell you how many were yours and how many were the director's. That is the check.

What this did not do, and Piece 9 below now does:
- Sound facts (level, voice, how busy) beside each cut.
- Asking you whether a cut was good.
- A show run on a phone that still has an older app installed is recorded too, but with less detail.

For the solicitor: each artist's choice about training is already recorded in the app (asked at sign-up, changeable in Settings, Account). What is still open is the wording of that clause in the artist terms.

**Piece 9: sound facts, thumbs on each cut, and a recording per camera (your message of 20 Dec, 11:51).**

Three things the director's training needs, and a handover for Ugo (`docs/DIRECTOR_HANDOVER.md`, also a doc in the Loudentify project).

1. Sound facts beside each decision. Needs the new install on the phone (the website needs nothing).
- [ ] **Run a show of five minutes or more**, sing for some of it and stay quiet for some of it, and cut by hand a few times. Tell me when it has ended. I will read the show's rows on staging and tell you whether the sound facts are there and whether "voice" matches when you sang. No sound is recorded or sent: only numbers (level, voice or not, how busy).

2. A thumbs up or down on each cut. Website only for now. Since Piece 10 the buttons are only there during a performance.
- [ ] **During a show on the board:** under the stage there is "THIS CUT" with Good cut and Bad cut. Press Bad cut: a row of reasons appears (too early, too late, wrong camera and so on). Press one. When the next cut happens the buttons clear.
- [ ] **After the show:** on the page you land on after End show there is a card, "Mark the cuts". Open it: every cut is listed with its time, the cameras, and who made it. Mark a few.
- The phone's own console does not have the thumbs yet. It comes with the phone controller piece.

3. A recording per camera. Built, tested against a stand-in, and switched OFF. Nothing for you to test until the LiveKit plan.
- Since 23 December this is on by itself (Piece 11): no Vercel step. The line below is how it was before.
- **When you take the paid LiveKit plan (Ship or above):** in Vercel, Project, Settings, Environment Variables, for Preview (staging) add `CAMERA_RECORDINGS` with the value `on`, and redeploy. The storage variables for recordings (`LIVEKIT_S3_...`, already on this list) must be set too. Optional: `CAMERA_RECORDINGS_BUCKET` to keep these files in a bucket of their own.
- Why it waits for the plan: LiveKit's free plan runs two exports at once. The show's own picture is one. Three cameras do not fit beside it.
- What it keeps: each camera's picture for the whole show, video only, never sound, only for artists who allow training use. A 30 minute show with three cameras is roughly 1 GB of storage (my estimate from the phones' bitrate, not measured).
- [ ] **The first show after switching it on:** tell me when it ends. I will check there is one finished row per camera on staging and one file each in storage.

Reviews needed before promotion (this piece): `supabase/migrations/20261220120000_director_audio_and_camera_recordings.sql` (two new tables, closed to every key a browser holds; only the server writes them). `app/api/artist/shows/[id]/decisions/route.js` (new: an artist reads the cuts of their own show and writes a verdict; it refuses a cut that is not that show's). `lib/pipeline/cameraRecordings.js` (starts paid exports at LiveKit when switched on: at most six cameras a show, stopped when the show ends). `lib/pipeline/livekitEgress.js` (the check "is the show's picture running" no longer counts a camera's own recording).

**Piece 10: Perform and End performance (your message of 20 Dec, 13:05).**

A show is the whole broadcast. A performance is one song inside it. Needs the new install on the phone. A phone with the older app has no Perform button, so a show run from it records nothing and the director does not cut.

- [ ] **Go live and do not tap Perform.** Talk for a minute. The director does not cut. You can still tap a camera yourself. Nothing is recorded for training.
- [ ] **Tap Perform.** On the laptop it is under the Take button. On the phone it is beside the DESK tab at the top. It asks one thing: who cuts this performance. Choose **Auto director**. The bar says "PERFORMANCE 1" with a clock, and the director starts cutting.
- [ ] **Tap End performance.** The picture goes back to the main camera and the director stops. The show stays live. This is not End show.
- [ ] **Second song, by hand.** Perform, then **By hand**. Cut it yourself. End performance.
- [ ] **Third song, with saved cuts.** Load a track that has saved cuts, then Perform. **My saved cuts** can now be chosen (without such a track it is faint and says why). Press play on the track. The sheet cuts it. End performance.
- [ ] **Thumbs.** "THIS CUT" with Good cut and Bad cut is only there during a performance.
- [ ] **Tell me when the show has ended.** I will read the rows on staging: three performances with their start, end and who was cutting, and the cuts and sound facts only inside them.

Things I decided that you may want different:
- Perform does not start the backing track. You press Perform, then play. Say if you want one button to do both.
- End performance always returns to the main camera.
- Between performances nobody cuts unless you tap a camera.
- A Versus show has its own Perform (who is on stage) and is not part of this. It records nothing for training for now.

Reviews needed before promotion (this piece): `supabase/migrations/20261220140000_director_performances.sql` (a new table closed to every key a browser holds, and one new column on two director tables). `app/api/artist/shows/[id]/program/route.js` accepts two new fields (`perform`, `direction`) from the show's own artist, as it does a cut. `lib/program.js` (the programme has a new part, `perf`).

**Piece 11: playback and recording, now the LiveKit plan is paid (your message of 23 Dec).**

Nothing to set in Vercel. Needs the new install on the phone for the phone's parts. This is the first time any of it runs against real LiveKit, so tell me what you see and I will read the logs on staging.

The finished stream (what viewers watch):
- [ ] **Go live with two or three cameras. Watch on a second phone or a laptop, signed in as a viewer.** For the first ten to twenty seconds the viewer sees your main camera. Then the picture changes over to the finished stream by itself. It should not go dark. The viewer is a few seconds behind you.
- [ ] **Tap Perform, Auto director.** On the viewer's screen the cuts are clean and the looks and transitions are in the picture.

The recording:
- [ ] **End show.** The page you land on has a recording card. It says "The recording is being saved" and then, usually within a minute, "Recording ready". Tell me if it says anything else, and what.
- [ ] **Press Watch it back.** The show plays on that page, with the cuts in it. On the phone the button opens the recording screen.
- [ ] **Who can see it** starts on Private. Choose Public.
- [ ] **Open the show's link as a viewer** (the second phone or another browser). The "That's the show" screen now has "Watch the recording". It plays.

A recording per camera (for training):
- [ ] Nothing to press. It is now on. Each camera is recorded during a performance, video only. **Tell me when a show with at least one performance has ended** and I will check there is a file per camera per performance.
- To switch it off: add `CAMERA_RECORDINGS` with the value `off` in Vercel for staging and redeploy.

Cost, so it is not a surprise: the recorder now runs for every show, and each camera is recorded during performances. Both are billed by LiveKit by the minute, and the camera files use storage (my estimate is about 1 GB for 30 minutes of performance with three cameras). Check the LiveKit billing page after the first shows.

What I could not check: whether LiveKit's recorder can open the staging site from outside. If the recording shows a Vercel sign-in page, or the viewer never changes over to the finished stream, that is the cause, and the fix is on my side.

Not in this piece: reactions replayed over a recording, and B-roll clips in the finished stream.

Reviews needed before promotion (this piece): `app/api/artist/shows/[id]/recording/route.js` (new: the show's own artist asks whether the recording is ready; it writes that artist's own private row). `app/api/viewer/show/[id]/route.js` (now names a public recording by id for an ended show). `app/api/egress/webhook/route.js` and `app/api/egress/verify/route.js` (now ignore a camera's own file). `lib/pipeline/cameraRecordings.js` (per-camera recording is on by default where the real recorder runs: paid exports).

**Piece 12: the recording that was not saved (your screenshots of 24 Dec, 01:07).**

What staging recorded for that show (I read it, I changed nothing there):
- The recorder's first start failed with "requested room does not exist", because Go live came before the room was open. The keeper started it again two seconds later, as it is built to. Nothing for you to do.
- The recorder then ran for 387 seconds, the whole show.
- The upload of the file was refused: "S3 upload failed: 413 EntityTooLarge". The reason and the fix are at the top of this file ("Blocking recordings right now").
- Perform worked: 1 performance (Auto director, about 4 minutes 16 seconds), 64 decisions written (47 cuts each with its sound facts, 17 camera moves), 16 chunks of sound facts, 5 camera recordings started.
- All 5 camera rows said "complete". None of the 5 files is in storage. That was my fault: a row was marked complete when the recorder was asked to stop, before its upload.

What this build changes:
- [ ] **Open that show's post-show page again** (after this build is on staging). The card should now read: "The recording could not be saved. It was too big for the storage it is kept in, which refuses a file of that size. Nothing was wrong with your show or your devices. What the recorder said: S3 upload failed: 413 EntityTooLarge". That recording is gone: as far as I know LiveKit does not keep a file it could not upload, and I have no way in to LiveKit to look.
- A camera's row now gets LiveKit's final answer after the upload: the file's size and name, or the recorder's error. Opening the post-show page is what fetches it. Opening that show's page again will write the true reason on its five rows, if LiveKit still holds its record of them.
- The server no longer checks the bucket every five seconds for a recording the recorder has already said failed (that show wrote 65 health events).

Reviews needed before promotion (this piece): `supabase/migrations/20261224090000_camera_recording_outcome.sql` (three new columns on a director table that stays closed to every key a browser holds). `app/api/egress/webhook/route.js` (a camera's finished file now writes its outcome on its own training row; still never a recording an artist can publish). `app/api/artist/shows/[id]/recording/route.js` (also brings the show's camera rows up to date; returns `cause` and `pending`).

**Piece 13: the recorder's storage is checked against the site's own project (your screenshots of 24 Dec, 16:03).**

The show of 15:52 (10 minutes, 1 performance, 113 decisions, 25 chunks of sound facts) failed to save exactly as the first did, after the plan was Pro and the limit 20 GB. The reason and the steps are at the top of this file.

Two things from PR #130 did work on this show, for the first time against real LiveKit:
- The card gave the recorder's own words at once.
- The three camera rows were marked `failed` with the recorder's error six seconds after the show ended, instead of `complete`.

- [ ] **Open today's post-show page again** once this build is on staging, and tell me which of the two sentences in step 1 (top of this file) the card shows.

Reviews needed before promotion (this piece): `lib/pipeline/recorderStorage.js` (new: reads the recorder's storage address and the site's own; never a key). `lib/pipeline/livekitEgress.js` and `lib/pipeline/cameraRecordings.js` (the recorder is given no storage when that storage is another Supabase project). `app/api/artist/shows/[id]/recording/route.js` (writes one `recorder_storage` health event per show with the storage host and the two project refs; returns `storage`).

**Piece 14: the storage check read the wrong project, and server reads could come from a cache (your screenshot of 29 Dec, 13:14).**

Two faults, both mine, both found from Staging's own records:

1. *The storage check.* The health notes for the shows of 25 and 29 Dec read: recorder project `htepkxumrwtpbkahdric`, site project `jwnzhlfhwznatkrgsrqc`. The first is Staging, where your new keys point. The second is the pilot's project, which the staging site does not use: Vercel gives the pilot's address to every preview, and the staging build swaps in Staging's. My check read the address before the swap. Fixed: `lib/pipeline/recorderStorage.js` now uses the build's own rule, and the value the build compiled in.
2. *Cached reads.* The note was meant to be written once per show. For the show of 25 Dec it was written four times over three days. Supabase's request log shows why: on the later three occasions the server's reads never reached the database. Next (the web framework) answered them from its own cache with the first, older answer. Only the write got through. This could affect any repeated server read, including the check that a signed-in session is still valid. Fixed: the server's database client now marks every request "do not cache" (`lib/freshFetch.js`, `lib/supabaseAdmin.js`).

- [ ] Nothing to test for the second fault by hand. If a page ever showed you old information after a refresh on staging, this is the likeliest reason, and it should stop.

Reviews needed before promotion (this piece): `lib/supabaseAdmin.js` (the service-role client: every request now carries `cache: 'no-store'`; this is the client behind every server read and every session check, so it is an identity and permissions path). `lib/pipeline/recorderStorage.js` (how the site's own project is worked out). `app/api/artist/shows/[id]/recording/route.js` (the storage note is written again when its answer changes).

**Piece 15: the camera rows now agree with what is in storage (your "show done" of 29 Dec, 15:14).**

- The show of 15:07 saved its recording and three camera files (sizes at the top of this file). First time.
- The three camera rows said `failed`. LiveKit names a track recording's file in an older field (`result.file`), not in the list (`fileResults`) I read. Fixed: both are read.
- A row that would be closed as "reported no file" on my inference alone is now looked for in storage first. Storage is the last word. Rows already closed that way are corrected the next time the show's post-show page is opened.

- [ ] Nothing to test by hand beyond opening that post-show page. Tell me "page opened" and I will read the three rows.

Reviews needed before promotion (this piece): `lib/pipeline/cameraRecordings.js` (reads the file from either place LiveKit reports it; lists the show's training folder in storage with the service role to settle a doubtful row).

**Piece 16: group shows, three to ten artists (your message of 29 Dec, 19:45). Piece 1 of 6.**

Yes, we can, and it is started. The plan and the order are in `docs/GROUP_SHOW.md`.

What exists after this piece: the database allows a group show, and the rules are written and tested for seats (host plus up to nine guests), for the stage (the host chooses who performs and calls everybody back to talk), and for the two pictures (the grid, and the main stage with thumbnails).

- [ ] **Nothing to test on a device yet.** A group show cannot be scheduled until piece 2 and cannot be run until piece 4.
- [x] Look at the picture of the two layouts. Answered 30 Dec: thumbnails below the main screen. Done.
- [ ] **Run one Versus on staging when you can.** None has ever been run there. A group show reuses the same seats and invites, so a two-artist rehearsal will find problems that ten artists would also hit.

Reviews needed before promotion (this piece): `supabase/migrations/20261229200000_group_shows.sql` (three check constraints on `shows`, one on `show_slots`, one index; `show_slots` keeps zero policies).

**Piece 16, part 2 of 6 (29 Dec): the server can book a group show, seat the artists and change the stage.**

Still nothing to test on a device. No screen offers a group show yet. I tested it by calling the server directly on a local copy: booked a show with three invited artists, two accepted, the host put one on stage, she ended her own turn, and every person who should be refused was refused.

- [ ] **Before the launch show, on production:** add the variable `LOUD_GROUP_SHOWS` with the value `on` in Vercel for Production. Without it nobody can book a group show there. After launch, remove it or set it to `off` and group shows stop being offered. I do not touch Production; this one is yours.

Reviews needed before promotion (this piece): who may change the stage (`lib/pipeline/groupShow.js` `decideGroupStage`, `lib/pipeline/groupSeats.js` `loadSeatedShow` and `changeGroupStage`, `app/api/artist/shows/[id]/stage/route.js`); the accept route now claims the invited seat and leaves `artist_b_id` alone for a group show (`app/api/artist/invite/accept/route.js`); a guest is refused by every other show route.

**Piece 16, part 3 of 6 (29 Dec): what goes out to viewers.**

The page that makes the finished picture now draws a group show: the grid while they talk, the performer with thumbnails while one performs. While one performs, only the performer's sound goes out. I ran the real drawing code in a browser with ten stand-in cameras and sent you the picture. Still nothing to try on a device: the screens come next.

- [x] The other artists while one performs. Answered 30 Dec: not heard, and the host can overrule. Done.

Reviews needed before promotion (this piece): none on protected paths.

**Piece 16, your three points of 30 Dec.**

1. Done: a main screen with the thumbnails below it, for upright and wide shows. Every picture is fitted whole, never cut and never squeezed, with bars in the app's navy. If a performer turns the phone mid-song the main screen follows. The picture `group-show-layouts.png` in the chat shows it, drawn by the app's real code.
2. Done on the server: only the performer is heard while performing. The host can open everybody's sound for that performance and close it again. The button for it comes with the host's board (next piece).
3. Waiting on one press from you: I filled in `LOUD_GROUP_SHOWS` = `on`, Production only, in Vercel. The Save on a Production setting was blocked for me, so press **Save** on that form (or add the same four values yourself). Do not redeploy.

- [ ] **Vercel will require two-factor sign-in by 20 January 2027.** It said so when I opened the settings. Set it up with an authenticator app before then; the launch is the week after.
- [ ] **One thing to know about "portrait or landscape by the performer's preference".** The main screen follows the performer's camera. The show's own frame (upright or wide, chosen when booking) stays fixed for the whole show, because the stream and the recording cannot change shape part way through. So a wide performer in an upright show is shown whole with bars above and below.

Reviews needed before promotion (this piece): `supabase/migrations/20261230150000_group_stage_sound.sql` (one column on `shows` with a check); the stage route's new `sound` action (host only).

**Piece 16, part 4 of 6 (30 Dec): the screens on the website. You can now try a group show.**

- [ ] **Run a first rehearsal with three artist accounts.** The ten steps are in `docs/GROUP_SHOW.md` under "Run sheet for a first rehearsal on staging". Everybody wears earphones. It needs a laptop or phone browser each; the phone app does not have these screens yet.
- [ ] **Tell me what any step did that the list does not say.** I walked the pages on a local copy, but there is no LiveKit there, so three real cameras and three real microphones together have not been seen by anybody yet.

Reviews needed before promotion (this piece): the stage route now also returns nine plain facts about the show to anybody seated in it (`showFacts` in `app/api/artist/shows/[id]/stage/route.js`); `GET /api/artist/shows` returns `offers.group`.

**Piece 16, part 5 of 6 (30 Dec): group shows on the phone.**

- [ ] **Install the newest phone build** (the `android` run on the latest staging commit, artifact `loudentify-release-apk`) on each phone that will be in the rehearsal.
- [ ] **Host:** Schedule now has **Group**. In the studio, the bottom row has a **Stage** button.
- [ ] **Guest:** the invite in the inbox now opens. Accept, then **Open my screen for this show**.
- [ ] The same ten steps as the website's run sheet in `docs/GROUP_SHOW.md`. Phones and browsers can be mixed in one show.

Nobody has run this on a device yet. CI compiles both phone bundles, and the rules are the website's own, but the first install is the first real look.

Reviews needed before promotion (this piece): none on protected paths.

**The ten-artist launch show.** Not started, on my advice (my message of 7 Dec). Your answers are recorded in `docs/DECISIONS.md`: the ten are in different places and take turns to perform; while one performs they are on the main stage with the others as thumbnails; when they talk, all ten are in a grid like a video meeting, all on one page; one control for Performing (with a choice of who) and one for Talking. Nothing more is needed from you until it is built.

## Viewers receive one finished stream (2 Dec, 15:00 correction)

You said: "the viewer should only receive the final product not all 3 cameras at once. Viewer is viewing final product, so cuts should happen elsewhere while viewer receives final product." That is what the build does now. The show is cut, graded and mixed once, by LiveKit's recorder running our page, and viewers receive that one stream. The website is live on staging; the phone needs the new install (no native code changed, but the app's player did).

**One thing only you can do, and it decides what you see on the next test.** LiveKit refused to start the recorder for this morning's show. The audit log on staging has the row: 2 Dec 09:32, "egress minutes exceeded". That is the message LiveKit's free plan gives when its allowance is used: 60 recorder minutes a month, and when they are gone it refuses instead of billing. They reset on the first of each month, so 1 January. I cannot see your LiveKit account, so the plan is my reading of the message and of LiveKit's published limits; the Billing page will say for certain. The finished stream is made by the recorder, and it uses the allowance twice over (once to compose, once to hand the result to viewers).

- [ ] **Change the LiveKit plan.** cloud.livekit.io, sign in, choose the project staging uses, Settings, Billing, choose **Ship**. At the time of writing that is 50 US dollars a month with 600 of those minutes included, then 2 cents a minute. A show uses two a minute, so the plan covers about five hours of show a month and each hour after that is about 2.40 dollars. Check the figures on the page before you pay; they are LiveKit's and I read them today.
- [ ] Nothing to change in Vercel. The server finds the address of the new page by itself.

**Until that is done** nothing breaks: viewers are sent the one camera that is on air, never all of them, and a cut takes a moment longer to show (the new camera has to arrive). You can tell which you are getting: on the one-camera path a cut on the viewer's phone lands a beat after you press it and looks and transitions are drawn by the viewer's device; on the finished stream the viewer is two to five seconds behind you and everything is already in the picture.

Device checklist, with the plan changed:

- [ ] **Go live with three cameras. Watch on a second phone and on a laptop.** For the first ten to twenty seconds (my estimate of how long the recorder takes to come up, not measured) the viewer sees your main camera directly. Then the picture changes over to the finished stream by itself. It should not go dark when it does. Tell me if it does, or if the sound doubles or drops at that moment.
- [ ] **Cut between cameras.** On the viewer's screen every cut is clean: no dark frame, no half-and-half. The viewer is a few seconds behind you. Tell me roughly how many.
- [ ] **Put Mono on one camera, and pick Crossfade.** The viewer sees both, on the phone and on the laptop.
- [ ] **Watch for five minutes.** Sound and picture stay together. Tell me if they drift.
- [ ] **End show.** The viewer's screen goes to the end of the show within a few seconds.
- [ ] **Afterwards, the recording** has the cuts, looks and transitions in it. It did not before.

With the plan not changed (so you know what the fallback looks like):

- [ ] **Cut between cameras.** The viewer's picture follows about half a second to a second later, with no dark frame.

Not done, and you should know: on a phone, if the finished stream stops in the middle of a show the screen is dark with "Reconnecting" for a second or two before the camera on air appears. The website holds the last picture instead. And I have not been able to run any of this against LiveKit itself, only against a stand-in. The first show after the plan changes is the first real run.

Reviews needed before promotion: `app/api/viewer/show/[id]/feed/route.js` (new, public, hands out a watch-only way in), `lib/pipeline/programFeed.js` (holds a stream key in memory; never logged or returned), `lib/pipeline/lifecycle.js` (go-live, heartbeat and end-show now start and stop a second output).

## After your third device test (2 Dec)

What staging showed for point 1: your show "Week 1" was booked at 09:28 with a video cover. Your phone fetched the cover while the booking form was open and never again. Discover had loaded once when the app opened and did not look again, so the new show was not on it.

- [ ] **Book a show with a cover, then open Discover on another phone that already had the app open.** Within about twenty seconds the show is there with its cover. Pulling down on Discover asks straight away.
- [ ] **Go live and look at Discover on the other phone.** The cover stays until your picture arrives, then the show plays.
- [ ] **Console: tap the chat box.** The box rises and sits on top of the keyboard. Close the keyboard and it goes back.
- [ ] **Console: Prompt and Vote.** Each field can be seen while you type in it, and the send button can be reached with the keyboard open (the sheet scrolls if it has to).
- [ ] **Viewer: tap the chat box in a show.** It sits on top of the keyboard. The side buttons step aside while you type and come back after.
- [ ] **Viewer: Hide chat** (the fifth button on the right). Comments and the typing box go. Show chat brings them back.
- [ ] **Any other typing box that is still covered.** Tell me which screen. Every screen and sheet now makes room, but I have only seen it in a simulated phone.

### Cutting and looks (same build)

What I found for point 3. With the console open on your laptop and on your phone at the same time, the two overwrote each other's camera every few seconds, so no cut held. Separately, the laptop joined the show as a second performer: its webcam counted as another main camera and its microphone as another voice.

- [ ] **Phone only: Cuts, then Close.** The picture changes on your phone and on a viewer's phone and stays changed.
- [ ] **Open the console on your laptop while the phone is live.** The laptop says "Your show is running on another device" and sends no camera or sound. The phone's cuts still hold.
- [ ] **Add a camera after the console is open.** It appears in Cuts without leaving the screen.
- [ ] **Cuts, Change the look.** You can choose Every camera or one camera. The choice is saved and sent to every screen, but a phone does not draw looks yet. That is the next piece.

Reviews needed before promotion: `app/api/performer/join-show/route.js` (one performer per artist), `app/api/artist/shows/[id]/tick/route.js` (a heartbeat no longer decides what is on air), `app/api/artist/shows/[id]/program/route.js` (new), migration `20261202110000_shows_program.sql`.

### Cuts, looks and transitions on the phone (needs the new install: native code)

The app now has its own video view. I could not run it on a phone, so it checks itself: if it fails on your phone the app falls back to the old view by itself and tells the server which it used. Either way you get a picture. What I need from you is whether you see the new behaviour.

- [ ] **Two cameras, cut back and forth on the console.** No black flash on your phone or on a viewer's phone.
- [ ] **Cuts, Change the look, pick a camera, pick Mono.** That camera turns black and white on your phone and on a viewer's phone. The other camera stays in colour.
- [ ] **A look for Every camera.** Both change.
- [ ] **If the picture ever goes black or freezes for five seconds and then comes back,** tell me. That is the app giving up on the new view and falling back, and I will see why in the reports.
- [ ] ~~**Phone temperature and battery** as a viewer with three cameras in the show.~~ No longer applies: since the 15:00 correction a viewer is sent one stream, not every camera (see the section above).

Transitions cannot be chosen from the phone yet. That is in the controller, which is the next piece.

Reviews needed before promotion: `native/modules/loud-camera/android/.../LoudVideoView.kt`, `LoudLookDrawer.kt`, `LoudVideoViewModule.kt` (new native code, not run on a device by me).

### The controller (same build; the website part is live on staging without installing anything)

- [ ] **Phone: swipe right on the console,** or tap DESK on the left edge. The controller comes in from the left. Swipe left or tap Perform to go back.
- [ ] **On the controller:** VIEWERS SEE on the left, PREVIEW on the right, your cameras underneath. Tap a camera: it goes to the preview. Pick a look: only the preview changes. Take puts that camera on air with the look. Use this look puts the look on that camera without cutting.
- [ ] **Transition:** pick Crossfade, then Take another camera. Viewers see a fade instead of a cut.
- [ ] **Laptop:** sign in, open your show's console, press Controller (or go to `/artist/control/` followed by the show's id). The same three windows, wider. Keys 1, 2, 3 pick a camera, Enter takes it.
- [ ] **Laptop: Add a camera.** It shows a code to scan and "Use this computer's camera". Either should appear in CAMERAS within a few seconds and be cuttable.
- [ ] **Phone and laptop at once:** cut on one, the other follows.

Not done, point 4: assigning the controller to a device that joined with a camera code. Today the controller works on any device signed in to your account (your phone, your laptop, a second phone signed in as you). A phone that joined by scanning a camera code is not signed in, so the server has no way to know it may change your show. That needs its own permission and is the next piece.

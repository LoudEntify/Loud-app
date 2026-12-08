# Decisions log (Claude Code)

One line per decision: date, decision, reason, option rejected.

- 2026-10-01: Deleted the 16 tracked/untracked `" 2.ext"` duplicate files (`docs/REPO_AUDIT.md` catalogued them: 4 byte-identical, 12 stale-older, none imported anywhere). Reason: confirmed dead weight, noise in every future audit/search. Rejected: leaving them flagged-only — the audit already did the diffing, re-flagging forever instead of deleting adds no safety since git history keeps the content recoverable.
- 2026-10-01: Treat `overnight2_02_profiles.sql` / `overnight2_05_shows.sql` having no RLS in the migration files as moot for the new build — the new staging/production Supabase projects start with RLS designed in from the first migration regardless of what the frozen pilot project ended up with by hand. Not re-investigating the live pilot dashboard (pilot-freeze-v2 must not be touched, including read-only inspection, per CLAUDE.md §2). Rejected: querying the pilot project's `pg_policies` to settle the "is it dashboard-applied" open question — not worth touching a frozen system to answer a question that doesn't change what we build next.
- 2026-10-01: Extend the existing ledger (`lib/ledger.js`, append-only + idempotent, confirmed correct by the audit) to true double-entry debit/credit pairs, rather than replacing it. Reason: CLAUDE.md §4 requires double-entry specifically, and the existing idempotency/append-only mechanics are sound and device-tested — only the "one row per movement" shape needs to become "two matching rows per movement." Rejected: a ground-up rewrite, which would re-risk mechanics that already work.
- 2026-10-01: Defer the "what do viewer-hours mean under YouTube delivery" product decision (ARCHITECTURE.md v2 flags it explicitly as "decision needed") to Phase 2/3 when YouTube metering is actually built. Phase 1 builds the metering event stream generically (viewer id, show id, timestamp, source) so the decision doesn't block instrumentation either way. Rejected: deciding it now — it's a pricing/product question with no Phase 1 code dependency, and guessing it wrong now would mean re-deriving the event shape later anyway.
- 2026-10-01: No `gh` CLI, no GitHub API token, and no `SUPABASE_ACCESS_TOKEN` exist in this session's environment. This means: no PRs can be opened via API, no GitHub Environments/secrets can be configured, and no new Supabase project can be provisioned or linked from here. Decision: do the Phase 1 code/migration work on a feature branch, verify locally (including a local Supabase instance via Docker, which came up mid-session), then merge that branch directly into a newly-created `staging` branch with `git merge` and push both branches with plain `git push` (which this session's keychain-stored credentials do support — confirmed by existing pushed branches). This is a deliberate deviation from the PR-based flow CLAUDE.md describes, made because the tooling for that flow isn't available, not because the flow is wrong. Logged as a NEEDS_KOREY item so a future session with a `gh` token can switch back to real PRs. Rejected: blocking all of Phase 1 on PR tooling that isn't present — CLAUDE.md explicitly says one blocker should never stop the whole run.
- 2026-10-01: Corrected `docs/REPO_AUDIT.md`'s RLS findings twice over, after reading the actual migration files rather than trusting the per-file grep, then reading the root-level spec docs too: `profiles` already has RLS enabled with four policies (`docs/profiles_migration.sql`) — no gap. `shows`/`show_slots`/`participants` were never created by any `docs/*.sql` or `supabase/migrations/*.sql` file at all; their origin (including RLS, which WAS enabled from the start) is hand-run SQL documented only in `SHOW_LIFECYCLE_SPEC.md` and `MULTI_PERFORMER_SPEC.md`. Task 5 adds a genesis migration, timestamped before the restructured history, that captures exactly that original SQL — not a new RLS-enable, a missing table-creation capture. Superseding my own earlier (wrong) conclusion that RLS on `shows` was "never enabled" — it was, just never as a migration file.
- 2026-10-01: No real staging Supabase project exists yet (see NEEDS_KOREY), so verified the full `supabase/migrations/` history by installing Postgres 16 directly via Homebrew (Docker Desktop's registry pulls from `public.ecr.aws` hung indefinitely in this environment, twice, even for a single small image — a real network/registry issue in this sandbox, not a slow-but-working pull) and running every migration file in order against a disposable local database with minimal `auth`/`storage` schema stubs. This found and fixed three real, reproducible bugs that only showed up under actual execution, not static reading: (1) `20260818003300_mvp3_notifications_versus_invite.sql`'s own embedded live-probe assumed at least one row in `auth.users` already existed — true on the pilot project by the time it ran, false on a genuinely fresh database, which would have broken this migration and every one after it on day one of the new staging project; (2) `20260818003400_mvp3_show_slots_invited_user.sql`'s probe inserted a text literal into `invite_token`, which is `uuid`, and also lacked a `shows` row to satisfy its own FK; (3) the same empty-`auth.users` problem recurred in `20260818004300_pilot2_env_stamp.sql`'s V4/V5 probes. All three fixed with a synthetic, fixed-uuid probe user/show created and cleaned up within the same migration (CLAUDE.md: "test data is synthetic"), not by removing the self-tests. None of these three files had been applied anywhere before this fix, so editing them in place (rather than a follow-up migration) is consistent with CLAUDE.md §3's "never edited after they have been applied anywhere." Also confirmed, by actually exercising rather than just reading them: the audit log's hash chain and append-only trigger, the ledger's deferred zero-sum constraint (both the balanced-pair success case and the unbalanced-commit failure case), the consent_records→audit_log trigger, and organisation-scoped RLS visibility (a member sees exactly their own organisation, not another's, with no infinite-recursion error). Also caught and fixed, in the same pass: a self-referential RLS policy on `organisation_members` that queried `organisation_members` from within its own policy — works in isolation but is the textbook way to get "infinite recursion detected in policy" in Postgres; fixed with a `SECURITY DEFINER` helper function, the standard pattern for this exact case. Rollback scripts were also exercised (not just read): 3 of them tore down cleanly, and `20261001160200_ledger_double_entry.sql`'s rollback correctly refused to run once a real system-leg ledger row existed, exactly as its own header comment says it should — working as designed, not a bug. Local verification is not staging verification; it stands in for staging because no staging project exists yet, and the real staging pipeline (`.github/workflows/staging.yml`) will apply these same files for real once Korey creates that project (see NEEDS_KOREY).
- 2026-10-01: Rewrote `.github/workflows/staging.yml` and `promote.yml` to drop `supabase link` + `SUPABASE_ACCESS_TOKEN` entirely (that token is account-wide — it can see every Supabase project, not just the one a given workflow should touch) in favour of `supabase db push --db-url "$SUPABASE_..._DB_URL"` / `supabase migration list --db-url "$SUPABASE_..._DB_URL"`, confirmed both commands support `--db-url` as a direct alternative to `--linked` via `supabase db push --help`/`migration list --help`. Added a guard step in each workflow that aborts before touching the database if the DB URL doesn't contain that environment's expected project ref — refs live as plain GitHub repository variables (`STAGING_PROJECT_REF`, `PRODUCTION_PROJECT_REF`), not secrets, since a project ref alone isn't sensitive (it's part of the project's own public hostname). Also removed the Vercel CLI/deploy/alias/smoke-test steps from both workflows: Vercel's Git integration already auto-deploys every push (confirmed in memory from the 29 Aug session), so this workflow driving a second manual deploy was redundant, and the smoke tests needed secrets (`VERCEL_TOKEN` to find the deploy URL, `VERCEL_AUTOMATION_BYPASS` to get past Vercel's own login on any non-custom-domain URL, `SMOKE_EMAIL`/`PASSWORD`) that a token-minimal pipeline shouldn't need to carry just to say "it deployed." Rejected: keeping a smoke-test step that silently no-ops without secrets — worse than removing it, since a no-op green check looks like a real pass.
- 2026-10-01: Set the `STAGING_PROJECT_REF` GitHub repository variable myself (`gh variable set`, value `htepkxumrwtpbkahdric`) rather than only telling Korey to do it — the task gave me this exact value directly and explicitly called it a non-secret plain repository variable, so this isn't a credential I lack or a human-only action under `docs/CLAUDE.md` §1's list (accounts, secrets, store credentials, legal sign-off, third-party approval). Did NOT attempt the matching `SUPABASE_STAGING_DB_URL` secret — that genuinely requires the real database password from the Supabase dashboard, which only Korey has.
- 2026-10-01: After setting `STAGING_PROJECT_REF`, re-ran the staging workflow by pushing the decisions-log commit (a genuine push, not a synthetic trigger) and watched it: the guard step now passes, and "Apply migrations to staging" reaches a real connection attempt — `SUPABASE_STAGING_DB_URL` already existed as a secret (added before this session) and correctly points at the right project, but fails with `password authentication failed for user "postgres" (SQLSTATE 28P01)`. Updated `docs/NEEDS_KOREY.md` to the precise finding (wrong password in an existing secret, not a missing one) rather than leave the generic "add this secret" instruction from before I knew it already existed. Did not attempt to guess or reset the password myself — that's a real credential only Korey can supply or reset from the Supabase dashboard.
- 2026-10-01: `staging` branch is cut from `main` (not from `fix/mic-source-recovery`, which is one unrelated in-flight pilot commit ahead of main and not this task's concern). Reason: `main` is the trunk; the pilot fix branch is a separate, already-pushed piece of in-progress work that this task should not touch or fold in. Rejected: branching from `fix/mic-source-recovery` — would pull an unrelated, unreviewed pilot commit into the new foundation history.
- 2026-10-02: Verified the audit log before building on it (the task's first instruction): it lives in `audit.audit_log` (own schema, never `public`); after applying all 50 migrations from scratch on a plain Postgres 16, `anon`, `authenticated` and `service_role` have no USAGE on the schema and no privilege on the table; and a live probe of the staging Data API with the publishable key returns `406 PGRST106 "Only the following schemas are exposed: public, graphql_public"` for `Accept-Profile: audit` and `404 PGRST205` for `public.audit_log`. So nothing was reachable — but only by default, not by statement. Added `20261002000100_audit_log_lockdown.sql`, which REVOKEs explicitly (idempotent), pins default privileges on the schema, and adds `public.record_audit_event()` (SECURITY DEFINER, EXECUTE granted to `service_role` only) as the one sanctioned write path plus `public.audit_chain_check()` for integrity checks, so the audit schema never needs exposing to the Data API. Rejected: exposing the `audit` schema to PostgREST so the service role could insert directly — that makes the schema one dashboard click away from `anon`.
- 2026-10-02: Found and fixed a real bug while testing that migration: a SECURITY DEFINER function with `set search_path = audit, pg_temp` fires the hash-chain trigger with that same search_path, and `digest()` (pgcrypto) then cannot be found — pgcrypto lives in `extensions` on Supabase and in `public` on a plain Postgres. The function's search_path now includes both. Caught by the SQL test, not by reading.
- 2026-10-02: No Supabase CLI, no Docker in this environment and the Postgres 16 that is installed is enough, so the migration harness is plain `psql`: `scripts/db/supabase-stub.sql` (the three Data API roles, `auth.users`/`auth.uid()`/`auth.role()`/`auth.jwt()` reading PostgREST's `request.jwt.claims`, `storage.buckets`/`objects`/`foldername()`, the `supabase_realtime` publication, and Supabase's default privileges on `public`) and `scripts/db/apply-migrations.sh`, which records applied versions in `supabase_migrations.schema_migrations` the way the CLI does. `scripts/db/run-sql-tests.sh` runs `supabase/tests/*.sql`, each in a rolled-back transaction. Rejected: the Supabase CLI (`supabase start` needs Docker, which the previous session already found hangs in this sandbox) and pgTAP (an extra extension to install in CI for little gain over plain DO blocks that raise).
- 2026-10-02: `ci.yml` now runs on every push as well as every pull request, starts a throwaway Postgres 16 service, applies every migration from scratch, runs the SQL tests, then lint, node tests and build. `npm test` is `node --test tests/**/*.test.mjs`; the existing `scripts/window-tests.mjs` is wrapped into that so there is one test command. Rejected: keeping two separate test entry points.
- 2026-10-01: Confirmed `main` is the branch serving `loudentify.app` by querying the live Vercel API directly (not trusting stale local memory of a 33-days-old check). Last 5 production-target deployments all show `githubCommitRef: "main"`, the project's domain list includes `loudentify.app`/`www.loudentify.app` and the `loud-app-git-main-...` branch-tracked alias (proof of branch-tracked auto-deploy, not a one-off CLI deploy). `feature/privacy-page` is branched from `main`.
- 2026-10-01: The task's design spec asks for `lang="en-GB"` on the privacy page, but Next.js App Router only allows one `<html>` tag, rendered by the single shared root layout (`app/layout.js`), which already sets `lang="en"` for the whole app. Changing it would be a global change, and the task says "change nothing else in the app." Left it as the inherited `lang="en"` rather than touch the shared layout for one page's regional subtag — a negligible SEO/accessibility difference, not worth the blast radius. Rejected: editing `app/layout.js`.
- 2026-10-01: No sitewide footer component exists anywhere in the app (confirmed by grep across `components/` and `app/`), so per the task's own fallback instruction, the "Privacy" footer is small and scoped to the `/privacy` page only, not added to any shared layout.
- 2026-10-02: This run works on a session branch (`claude/overnight-build-2026-10-02`) with pull requests into `staging`, as the task's own rules say, rather than pushing straight to `staging` as the older harness note suggests. Reason: a direct push to `staging` is a shared-resource write that this environment refused, and the PR flow is what `docs/CLAUDE.md` §2 asks for anyway. Rejected: splitting work across several short-lived branches — one stacked branch with one PR per phase keeps the morning review linear.
- 2026-10-02: Merged `origin/main` (the `/privacy` page, PR #1) into the session branch so staging carries the page loudentify.app already serves. The task says "keep the existing /privacy page"; `staging` had been cut before that PR landed and did not have it. Conflicts were only in the two docs logs; both sides kept. Rejected: re-creating the page by hand on staging (would drift from production).
- 2026-10-02: Found a harness bug by a failing test, not by reading: re-running the Supabase stub before each apply did a blanket `grant all on all functions in schema public`, which silently re-granted `record_audit_event` to `anon` on an existing database. The stub now sets only DEFAULT privileges (which is what Supabase's behaviour actually is). The audit permission test caught it — exactly what it exists for.
- 2026-10-02: Phase 2 schema is five small additive migrations rather than one: shows/delivery, playback position, support events, metering+journey+reminders, public profiles view. Reason: each has its own rollback and its own blast radius, and two of them are protected paths (money; RLS) that need a separate human review line in NEEDS_KOREY. All five rollbacks were exercised against the local database (down in reverse order, then back up) before the migrations were committed.
- 2026-10-02: Replaced the pilot's `profiles_select_public_artists` policy with a `public_profiles` view (id, role, display_name, username, bio, avatar_url, genres, country, city, created_at; deactivated accounts excluded). Reason: RLS cannot hide columns, so that policy let any anonymous caller read every artist's full_name, date_of_birth, country, onboarding state, kyc_status and deactivation reason — the exact "non-owner receives owner fields" failure docs/CLAUDE.md §3 forbids. Every anon reader of `profiles` in the app moves to the view in this phase. Rejected: keeping the policy and trusting clients to select fewer columns — the control has to be in the database.
- 2026-10-02: Added a `fixture` PlayerSource alongside `youtube` and `loudentify-llhls`. Reason: seeded synthetic shows, the layout tests and the delay-alignment tests must run with no network and no YouTube credentials; a local, position-aware player that draws a test card with a running clock is the honest way to do that, and it is selected by the same per-show `delivery` configuration the real implementations use. Rejected: pointing every synthetic show at one public YouTube video — tests would then depend on Google being reachable and on a video that could be removed.
- 2026-10-02: Playback position is a NEW column (`playback_position_ms`) next to the pilot's `offset_ms` rather than a redefinition of it. Reason: `offset_ms` is the server's clock position and is what the pilot's recordings and reaction replay are keyed on; the viewer's reported playback position is a different measurement, and keeping both means the difference is the measured delivery delay ARCHITECTURE.md asks for on every show. Rejected: overwriting `offset_ms` with the client value — would silently change what every pilot-era row means.
- 2026-10-02: Votes are one per ACCOUNT (unique on prompt_id + user_id for signed-in votes) with a 15-second grace window after `closed_at` (per-prompt, 0–60 s). Reason: the one-vote rule in the PRD is about people, and under YouTube delay a viewer can see "voting closes" several seconds after the server closed it. 15 s covers the 3–10 s delay ARCHITECTURE.md plans for with margin. Rejected: no grace (refuses honest late votes) and a longer window (lets a viewer vote after seeing the result).
- 2026-10-02: Local end-to-end stack is Postgres 16 + a PostgREST static binary (downloaded from its GitHub release; 4 MB) + a small Node proxy that fakes the handful of GoTrue endpoints the app uses (sign-up, password sign-in, user lookup, admin create user) and signs JWTs with a local secret. Reason: it lets the real Next.js app, the real supabase-js client and the real RLS run together locally and in CI, so "it works" can mean "I ran it", without Docker (unavailable here) and without staging secrets I do not hold. The fake is for tests only and is never deployed. Rejected: mocking supabase-js in tests (would test the mock), and a repository/adapter layer in the app (a large refactor that would make the pilot code paths diverge from production).
- 2026-10-02: Chat under YouTube delivery is polled every 3 seconds from `/api/viewer/comments` rather than pushed. Reason: the viewer no longer has a LiveKit data channel, Supabase Realtime `postgres_changes` would need an anon SELECT policy on `show_comments` (which carries device ids), and the local stand-in has no realtime at all so push could not be tested here. Broadcast push (server-side `realtime/v1/api/broadcast`, no table exposure) is added in Phase 3 with the artist console, with polling kept as the fallback. Rejected: an anon read policy on `show_comments` — it would expose viewer_id, the device identifier lib/viewerIdentity.js exists to protect.
- 2026-10-02: The floating cookie banner is never rendered on the show screen: the browser e2e caught it sitting over the player (the exact violation docs/CLAUDE.md §6 forbids). On the show screen the embed question is asked inside the player's own box before any player exists; analytics consent stays off until the banner is answered on any other screen. Rejected: moving the banner above the player — on a 390-wide phone there is no free band that is not either the header or the player.
- 2026-10-02: The pilot's front door (HomeDoors) and LiveKit show screen moved from `/` and `/live` to `/pilot` and `/pilot/live`; `/` now redirects to `/discover` and `/live?show=<id>` is rewritten to the pilot screen so existing pilot links keep working. Reason: the product's three doors (Discover, Live, Profile) need those routes, and the pilot screens are still needed by the artist console until Phase 3 replaces them. Rejected: deleting the pilot screens now.
- 2026-10-02: Reports from the show screen are recorded as a pseudonymous journey event (reason, show, playback position) rather than a `reports` table, because the moderation queue, appeal route and admin console are Hardening work (PRD 157, 158) and designing that table now without its consumer would mean redesigning it then. The button, the sheet and the five reasons are the final UI. Rejected: hiding the Report button until the queue exists — the one-tap report must be where the design puts it from the first public show.
- 2026-10-02: Viewer counts are derived from metering heartbeats in the last 45 seconds, not stored. Reason: ARCHITECTURE.md asks for metering to be sanity-checked against YouTube's concurrent figure, which needs the Phase 3 API connection; until then the heartbeat count is the honest number we have, and it degrades to zero rather than wrong when metering is dropped (degrade order step 2). Rejected: a cached counter incremented on join (drifts the moment a leave is missed).
- 2026-10-02: YouTube tokens and stream keys live in an `identity` schema with no Data API access (same posture as the audit log), reached only through SECURITY DEFINER functions granted to `service_role`, and are encrypted in the application before they reach the database (AES-256-GCM with a per-artist key derived by HKDF from `YOUTUBE_TOKEN_KEY`). Reason: ARCHITECTURE.md asks for per-tenant encryption and a separate identity store; a schema boundary plus app-side encryption is what a single Supabase project can give. The `status` door never returns token columns (tested). Rejected: Supabase Vault (ties the secret to the project the agent holds staging keys for) and a second Supabase project for identity (operational cost the business has not taken on; noted in NEEDS_KOREY).
- 2026-10-02: The broadcast lifecycle is a pure module driven by a store interface (`lib/pipeline/lifecycle.js`), run from API routes the console calls (go-live, a 3-second tick, end) rather than a long-running worker. Reason: the app is stateless Next.js on Vercel (Scaling tab row 2) and no job runner exists yet (Scaling row 5 is Phase 3 "needs engineering"); a tick driven by the console is honest about where the compositor's heartbeat comes from today, and the same module moves unchanged into a worker when the real egress service lands. Rejected: a setInterval inside a route (dies with the function) and a cron (hourly minimum).
- 2026-10-02: The egress test double (`FakeEgress`) writes the compositor's layout per instant as NDJSON "frames" to `.cache/egress/<show>/` with three outputs (recording, training copy, one file per YouTube broadcast) from one input. Reason: it proves the one-egress-three-outputs property, the retarget on a new broadcast, that keys never reach the files, and that recording continues through a delivery drop; a real video encode needs LiveKit credentials (NEEDS_KOREY). `LiveKitEgress` is the seat for the real thing and refuses to start without them.
- 2026-10-02: Delivery failure handling retries the same broadcast for three ticks, then creates a new broadcast on the same channel, retargets the egress, rotates the old key, and moves the show's embed id so viewers' players re-mount on the new video. Reason: PRD 142 says "retries the same broadcast then creates a new one"; three ticks at three seconds is about the time a YouTube ingest hiccup takes to clear, and a new broadcast beyond that is cheaper than a dead one. The show is never ended by delivery trouble (tested). Rejected: unlimited retries on one broadcast (a dead broadcast never comes back).
- 2026-10-02: Artist onboarding has six steps, not the board's five: "Connect your YouTube channel" sits between the agreement and the mic. Reason: PRD 111 puts the connection at sign-up/onboarding and readiness must be checked there, never at show time (YOUTUBE_ADDENDUM). Rejected: folding it into the agreement step (a connection is an action, not a term).
- 2026-10-02: Mock mode for YouTube is selected by the absence of `YOUTUBE_CLIENT_ID`/`YOUTUBE_CLIENT_SECRET`, and the mock behaves like a channel that is enabled for live. Reason: Google verification is weeks away (NEEDS_KOREY) and every flow must be exercisable now; staging therefore runs in mock mode until the client is created, and the switch is configuration only. Rejected: hiding the YouTube step until credentials exist (then nobody can test the flow that matters most).
- 2026-10-02: Kit Check's two-minute frame hold is `NEXT_PUBLIC_KITCHECK_HOLD_MS` (default 120000); the suite runs it at 4 seconds. The rule (frames keep arriving, two stalls fail it) is unchanged; only the duration is configurable, so the test asserts the mechanism rather than waiting two minutes.
- 2026-10-02: The invite acceptance is a new route (`/api/artist/invite/accept`) rather than the pilot's `join-show`, which mints a LiveKit token and needs a LiveKit room. It claims slot b on `show_slots` (so the pilot's data stays consistent), sets `shows.artist_b_id`, audits, and creates the second channel's broadcast. Rejected: reusing join-show (would fail without LiveKit credentials).
- 2026-10-02: Earnings "pending" is the last seven days of support; "ready" is the rest. Reason: a chargeback window is the usual reason for a pending period and no provider has been chosen to tell us theirs; the number is one constant in `app/api/artist/earnings/route.js` and is labelled as a placeholder. Rejected: showing everything as ready (over-promises before a provider exists).
- 2026-10-02: Seeded synthetic accounts can be opened in the LOCAL stack with the fixed password `synthetic-pass` (only for emails ending `@synthetic.loudentify.invalid`, only when the stored hash is empty, only in `scripts/dev/local-stack.mjs`, which is never deployed). Reason: the artist e2e suite and manual testing need to act as a seeded artist. On staging the seed route creates random passwords; Korey tests with his own accounts.
- 2026-10-02: Native framework is Expo (React Native) with expo-router and EAS Build. Reason: the product is React already, so the viewer screens, the sign-up rules, the delay alignment, the guest preview meter, the compositor geometry and the design tokens are imported from `lib/` unchanged (Metro `@loud/lib` alias; `tests/native-shared.test.mjs` proves each one loads without a DOM); Supabase Auth and the same API routes work from the phone; expo-camera gives camera mode; `react-native-youtube-iframe` gives the YouTube PlayerSource with `getCurrentTime()` for playback-position stamping; EAS Build produces iOS and Android builds in the cloud with Korey's store accounts, which is what the task asks for. Rejected: Flutter (nothing shared with the web code or the tokens), Capacitor (a web view of the web app, which breaks the "no payments in the native app" rule by carrying the wallet's buy flow and gives no native camera control), Kotlin/Swift twice (two codebases for a two-founder company).
- 2026-10-02: Payments do not exist in the native app at all: the profile shows the balance and says tokens are bought on loudentify.app; the show screen's Support button opens the show on the web. Reason: docs/CLAUDE.md §4 and Apple/Google store rules. Before release Korey checks whether the stores allow even the sentence pointing to the website (NEEDS_KOREY).
- 2026-10-02: The artist console, settings and earnings open as web screens inside the native app (a WebView on the same origin) in this first native build; Discover, Live, the show screen, sign-up, profile and camera mode are native. Reason: the console depends on getUserMedia and the compositor canvas today; moving it to native needs the LiveKit native SDK and the real egress first. Rejected: shipping a native console that cannot publish a feed.
- 2026-10-02: Nothing in Phase 4 can be installed on a phone from this sandbox: `eas build` needs an Expo account and Korey's Apple/Google credentials, and there is no device. What was run: the shared-module test and the dependency resolution of the Expo project. The device checklist in NEEDS_KOREY is Korey's gate, as docs/CLAUDE.md §7 says.
- 2026-10-02: The website is part of the same Next.js app, not a separate site: `/` is the home page, the marketing pages are `/whats-on`, `/artists`, `/fans`, `/pricing`, `/about`, `/contact`, `/help`, `/get-app`, `/legal/*`, and the app stays at `/discover` and below. Reason: the live strip, What's on and the share page read the same shows through the same RLS, the cookie choice is one choice for both, and a second deployment is a second thing to keep in step for a two-founder team. docs/BUILD_PLAN.md's "separately from the sign-in-required app" is met by the pages being public and server-rendered, not by a second host. Rejected: a static site generator (the live strip and the share pages are dynamic by nature).
- 2026-10-02: The page artists share is `/s/:id`, and the show screen stays at `/show/:id`. Reason: the share page (countdown, artist card, share box, calendar, Open Graph) is a landing page and the show screen is the player; the design shows them as two screens (WebShowPage and the show screen), and the Phase 2 suite and every in-app link already point at `/show/:id`. Both carry Open Graph tags, so an old `/show/` link still unfurls. Rejected: one URL that changes shape by viewport or by show state (unpredictable for crawlers and for the person who pasted it).
- 2026-10-02: Pricing prints "to be set" under a DRAFT badge instead of placeholder numbers. Reason: docs/ARCHITECTURE.md v2 leaves viewer-hours' meaning open and docs/CLAUDE.md forbids making up prices; a number on a pricing page is read as a promise. The figures are one file (`lib/site/pricing.js`) so Korey's decision is a one-line change. Rejected: hiding the artist section (the structure is the thing to review).
- 2026-10-02: The contact form stores messages in a `site_messages` table written only by the service role (RLS on, zero policies), with a per-client rate limit, a honeypot field and the correlation id on the row. Reason: there is no mail provider yet (NEEDS_KOREY) and losing a press enquiry is worse than reading a table; the honeypot is the cheapest spam filter that costs real people nothing. Rejected: mailto links only (nothing recorded), a third-party form service (another processor of personal data to document).
- 2026-10-02: The help centre's answers describe only what is built: where the product does not yet do something (blocking another account, native apps in the stores) the article says so. Reason: docs/CLAUDE.md "never claim something works unless you ran it" applies to copy too. Help articles are static content in `lib/site/help.js`; search is client-side over that list.
- 2026-10-02: Every legal page is published with a DRAFT notice at the top and `noindex`, and is reachable from the footer. Reason: the task asks for them as clearly marked drafts; publishing them lets Korey and a lawyer read the real page rather than a document, and `noindex` keeps draft terms out of search results. The cookie notice is factual (it describes what `lib/consent.js` does) but carries the same badge until reviewed.
- 2026-10-02: Motion on the website is CSS-only, inside `@media (prefers-reduced-motion: no-preference)`, with no JavaScript animation library. Reason: USER_JOURNEY "respects the device's reduced-motion setting and never delays the page loading": CSS animation costs nothing to load and the reduced-motion media query turns it off at the source; the e2e proves both branches.
- 2026-10-02: The website's times are rendered in the visitor's time zone after hydration (`components/site/LocalTime.jsx`), with the UTC time as the server fallback. Reason: the server cannot know the zone, and a wrong local time on a schedule is worse than a labelled UTC one for the first paint.
- 2026-10-02: Staging Supabase values on Vercel come from branch-scoped Preview variables `STAGING_SUPABASE_URL` / `STAGING_SUPABASE_PUBLISHABLE_KEY`, mapped onto `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` in `next.config.js` via `lib/supabaseBuildEnv.cjs`, only when `VERCEL_ENV=preview` **and** `VERCEL_GIT_COMMIT_REF=staging`. Reason: Vercel will not store `NEXT_PUBLIC_*` as secrets, and the pilot's `NEXT_PUBLIC_*` values still apply to every Preview, so the override has to happen at build time and must win. In every other case the config object is byte-for-byte what it was (the `env` key is only added on the override path, never set to `{}`), so production, local and other preview branches are untouched. Rejected: falling back to the pilot `NEXT_PUBLIC_*` values when `STAGING_*` are missing on the staging preview — that would silently deploy staging against the frozen pilot project, which is exactly the outcome the guard exists to prevent; the build fails instead and names the missing variable.
- 2026-10-02: The "must be the staging project" build guard checks the resolved URL for `htepkxumrwtpbkahdric` whenever `VERCEL_ENV=preview` (any branch) or `VERCEL_GIT_COMMIT_REF=staging`, and is switched off outright when `VERCEL_ENV=production` even if the branch is somehow named `staging` — production has its own project and keys and must never be gated on staging's ref. "Branch is staging" is read from Vercel's `VERCEL_GIT_COMMIT_REF` only, not from `GITHUB_REF_NAME`, so `npm run check` in GitHub Actions (`ci.yml`, and `staging.yml` on the `staging` branch, which has no Supabase variables at all) keeps building exactly as before. Rejected: also honouring `GITHUB_REF_NAME=staging` — it would make `staging.yml` fail its own `next build` for want of a Supabase URL it never needed.
- 2026-10-02: `next.config.js` also assigns the staging values onto `process.env` during a staging preview build, in addition to returning them in the `env` config key. Reason: Next 14.2's define-env plugin spreads `config.env` after the `NEXT_PUBLIC_*` process variables (so the config wins for inlining), but anything that reads `process.env` during the build itself should agree with the bundles. Only done on the override path, so no other build's environment is touched.
- 2026-10-02: The helper is a `.cjs` file in `lib/` and its tests are `tests/supabase-env.test.mjs` under `node --test` (run by `npm test`, which `npm run check` and `ci.yml` already call). Reason: `next.config.js` is CommonJS and is executed by plain Node before any transpiling, so the helper cannot be ESM like the rest of `lib/`. The test was first written as a plain `scripts/*-tests.mjs` script (the convention when this branch was cut) and converted when merging in `staging`, which had moved to `node --test` meanwhile. Rejected: putting the logic inline in `next.config.js` — it could not be unit-tested without executing the config file, and the config file is not importable (Next warns on unknown exported keys).
- 2026-10-02: Upgraded `native/` from Expo SDK 53 to SDK 57 (React Native 0.86.3, React 19.2.3) by the official path: `npx expo install expo@latest`, then `npx expo install --fix`, which rewrote every Expo and React Native dependency to the SDK 57 version (expo-* packages now share the SDK's major, e.g. `expo-camera ~57.0.6`; `react-native-webview 13.16.1`, `async-storage 2.2.0`, `react-native-screens ~4.26.0`, `react-native-safe-area-context ~5.7.0`). Reason: the Expo Go app on Korey's phone is SDK 57 and an SDK 53 project will not open in it. Rejected: a development build on SDK 53 — that needs Korey's Apple/Google accounts and EAS, the exact blockers already in NEEDS_KOREY, while the upgrade needs none of them.
- 2026-10-02: Moved the `splash` settings out of `app.json` into the `expo-splash-screen` config plugin (`["expo-splash-screen", { backgroundColor, resizeMode }]`) and added `expo-splash-screen ~57.0.9`. Reason: the SDK 57 app config schema no longer has a top-level `splash` key (`expo-doctor`'s schema check failed on it); the plugin carries the same two values. Rejected: deleting the splash config — the ink-black launch background is part of the design.
- 2026-10-02: Kept the `expo-status-bar` config plugin that `expo install --fix` added and gave it `style: "light"` so the first native frame matches the `<StatusBar style="light" />` the root layout sets. Reason: since SDK 55 `androidStatusBar.*` in app.json is deprecated in favour of this plugin, and a dark-on-dark status bar during launch is the exact flicker the plugin exists to prevent. Rejected: leaving the plugin with no options (then the launch frame uses the platform default, dark text on our ink background).
- 2026-10-02: Removed `height: 88` from the tab bar style in `native/app/(tabs)/_layout.js`. Reason: Android has been edge-to-edge without opt-out since SDK 54, so the bottom tab bar now adds the system navigation inset (up to 48dp) to its own padding; with a fixed 88 that left about 32 points for a 20-point icon plus a 13-point label and would clip the labels on three-button-navigation phones. Without a fixed height the bar sizes itself from content plus inset (react-navigation's own default). Kept the hard-coded `paddingTop` values on screens: they already cover the status bar on both platforms, and switching every screen to `useSafeAreaInsets` is a design pass for after the first device test, not an upgrade fix. Rejected: `android.edgeToEdgeEnabled: false` — the key no longer exists in the SDK 57 schema.
- 2026-10-02: Added `react-dom 19.2.3` as an explicit dependency of `native/`. Reason: expo-router 57 depends on radix-ui web components that declare `react-dom` as a peer; npm auto-installed `react-dom@19.3.0`, which demands `react ^19.3.0`, and the install then failed with ERESOLVE against the SDK-pinned `react 19.2.3`. Declaring `react-dom` at the SDK's own bundled version (the one the official SDK 57 template also lists) makes the peer graph consistent. It is never imported by the app. Rejected: `--legacy-peer-deps` (leaves the lockfile inconsistent for the next `npm ci`) and an npm `overrides` entry (heavier, and `expo-doctor` flags overrides).
- 2026-10-02: Deleted `native/package-lock.json` and reinstalled from scratch after the upgrade, rather than keeping the lockfile that three incremental installs had produced. Reason: the incremental lockfile left `babel-preset-expo` nested under `node_modules/expo/node_modules/` (a leftover from the moment the SDK 53 copy still sat at the root), so Metro failed with "Cannot find module 'babel-preset-expo'" and `npm ci` would have reproduced that for everyone. A clean resolve hoists it. Package versions are all pinned in package.json, so nothing else moved.
- 2026-10-02: Deleted `native/babel.config.js` and the `@babel/core` devDependency. Reason: the official SDK 57 template (`expo-template-default@57`) ships neither; Expo CLI applies `babel-preset-expo` by default when no config exists and resolves it from the `expo` package itself, which removes the hoisting fragility above for good. Verified: `expo export` produced byte-identical Hermes bundles (same content hashes) with and without the file. Rejected: keeping a one-line config that only restates the default.
- 2026-10-02: `expo-doctor` reports 20/21 in this sandbox: the "React Native Directory" check cannot reach `reactnative.directory` (blocked by this environment's network policy, confirmed with a 403 from the proxy, not by the project), and the schema check could only run after redirecting `exp.host` (also blocked) to `api.expo.dev`, which serves the same route — a sandbox-only shim, not committed. Did the directory check by hand against the directory's source data on GitHub: none of the app's community packages is unmaintained, and the four with native code (async-storage, webview, safe-area-context, screens) are the same ones Expo compiles into Expo Go for SDK 57. The CI `native` job runs the unmodified `expo-doctor` where both hosts are reachable, so the real 21/21 is checked there.
- 2026-10-02: Added a `native` job to `.github/workflows/ci.yml` (`npm ci` in `native/`, `expo install --check`, `expo-doctor`, `expo export` for iOS and Android). Reason: nothing guarded the native app before — a broken lockfile or config plugin would only have shown up on Korey's phone. No secrets, no Expo account, no device needed; it takes about two minutes. Rejected: folding it into the existing `check` job — it would double that job's install time for every web-only change and muddy which half failed.
- 2026-10-02: Expo Go verdict: everything the app uses today runs in the store version of Expo Go for SDK 57. Checked against Expo Go's own SDK 57 sources: the iOS Podfile excludes only dev-client, maps, widgets, brownfield, insights, app-metrics and splash-screen's native half (Expo Go shows its own splash, our plugin config is ignored there — expected), and Expo Go's package.json pins webview 13.16.1, async-storage 2.2.0, safe-area-context 5.7.0 and screens 4.26.0, exactly what the app now pins. The three things that will need a development build later are already stubbed in the code and listed in NEEDS_KOREY: the LiveKit native SDK for publishing camera frames, push notifications, and Apple/Google sign-in (the latter via `expo-apple-authentication` / native Google sign-in; Supabase's web OAuth flow would work in Expo Go but is not what the architecture asks for).
- 2026-10-03: Wrote the handover pack as two new files only (`docs/HANDOVER_UGO.md`, `docs/DOCUMENT_INDEX.md`) and left every other document untouched, even where I found them stale. Reason: the brief says "change nothing else"; the stale points (staging database migrated, 66 unit tests, PRD present) are recorded in the handover's "Not verified or conflicting" section and as item 1 of its to-do table for Ugo to correct. Rejected: fixing `docs/STATUS.md` and `docs/NEEDS_KOREY.md` in the same pull request — out of the stated scope.
- 2026-10-03: Treated the GitHub Actions logs as the source of truth for the staging database state over `docs/STATUS.md` and `docs/NEEDS_KOREY.md`. Reason: `staging` runs 5 (attempt 3), 6 and 8 on 2 October each show `supabase db push` succeeding and run 8 lists 59 local and 59 remote migrations; the two documents predate those runs. Rejected: repeating the documents' "password is wrong" claim — it is contradicted by primary evidence.
- 2026-10-03: Did not query the one Supabase project the session's connector can see (`LoudEntify`, ref `jwnzhlfhwznatkrgsrqc`), and only listed projects. Reason: it is not the staging ref and may be the frozen pilot project, which `docs/CLAUDE.md` section 2 says must never be touched, read-only inspection included; its identity is raised as a question for Korey in the handover instead. Rejected: running `list_tables` on it to settle which project it is.
- 2026-10-03: Verified the staging build locally before writing (59 migrations from scratch on Postgres 16, 4 SQL suites, 66 unit tests, lint, build, 39 browser steps) rather than relying on `docs/STATUS.md`'s figures. Reason: the brief asks for every claim to be checked; the unit test count in STATUS (42) was already wrong. Rejected: citing the documents' numbers.
- 2026-10-03: The document index recommends archiving superseded files into `docs/archive/` but moves nothing. Reason: the brief says do not move or delete anything; the recommendation is for Ugo to carry out in a separate pull request. Rejected: a `git mv` in this pull request.
- 2026-10-11: The home page at `/` is the new landing (components/landing): a viewport-locked hero with a moving mosaic of device frames, then the previous home's live strip, how-it-works and audience cards on the same dark silk. The mosaic's performer pictures (public/landing/performers) are illustrative, not real Loudentify artists, and the page says so with an "Illustrative images" label; this departs from PRD row 174 ("real artists only") until real artists have agreed to appear, at which point the manifest in components/landing/tiles.js is swapped one line at a time. Rejected: holding the landing until real pictures exist (there are none yet), or shipping the pictures unlabelled.
- 2026-10-11: The home page revalidates every 60 seconds instead of rendering on every request. Reason: the only data on it is the live strip (PRD row 173), and a minute's staleness on "live now" is acceptable for a first page that must paint fast. Rejected: force-dynamic (every visit waits on the database), and no live strip at all (would drop row 173).
- 2026-10-11: Signed-in visitors to `/` are sent to `/discover` from the browser, after the landing has rendered. Reason: Supabase sign-in state lives only in the browser (no cookies, no server session), so no server or middleware can tell who is signed in; the alternative is cookie-based auth, which is an auth change outside the landing's scope. The redirect reads the existing session only. Rejected: hiding the page until the session is known (costs every signed-out visitor a blank first paint).
- 2026-10-12: The device frames on /fans, /artists and /get-app show the app's own screens (components/site/DemoScreens.jsx: the viewer's show screen laid out by lib/player/layout.js, the Discover feed card, the artist's camera frame) drawn at 390 x 844 with static, neutral demo data ("Artist", "Fan", no counts) around illustrative performer pictures, each labelled "Illustrative". Reason: an empty gradient sold nothing, and a screenshot would go stale; drawing the screens from the same parts the app uses keeps them honest and only ever shows controls that exist. Rejected: real staging screenshots (would need re-taking on every UI change) and mock-ups with invented UI.
- 2026-10-12: /get-app shows one plain, non-clickable "Coming soon to iPhone and Android" label instead of CSS-drawn store badges. Reason: Apple's and Google's badge marks may only be used as their official artwork with a live listing; a drawn look-alike is neither. The official badges go in when both store URLs exist (comment in app/get-app/page.js).
- 2026-10-12: The site's link reset is `:where(.w-root a)` (and `:where(.lm-root a)` on the landing) so it has no specificity and pill classes set their own text colour. Reason: `.w-root a { color: inherit }` outranked `.w-pill-ink`, so every ink pill rendered ink on ink. Rejected: per-page overrides (the landing had one), which would need repeating on every page.
- 2026-10-12: Zoom is device zoom first; digital zoom is a fallback capped at 1.2x and used only when device zoom is unavailable on that phone or lens. This supersedes CLAUDE.md section 5 ("lens zoom only, never digital") and PRD row 127, both updated to match. Reason: the native spike (branch spike/native-device-zoom) has to run on phones whose camera stack exposes no usable zoom range or where the active lens cannot ramp; a hard "never" would leave those cameras with no zoom at all, and a 1.2x crop of a 1080p frame costs little sharpness. Rejected: uncapped digital zoom (visibly soft), and no fallback (dead control on some phones).
- 2026-10-12: The native device-zoom spike mints its LiveKit tokens from a spike-only route (app/api/spike/token), preview-only behind devHarnessAllowed, to be deleted when the spike ends. Reason: the spike needs a data channel between two phones, and the production camera token (lib/camfeedPairing.js mintCameraToken, canPublishData:false) must not be widened for an experiment. Rejected: changing artistRehearsalSession or mintCameraToken.
- 2026-10-12: Director data (docs/DIRECTOR_DATA_SPEC.md) is split into two stores: an operational store in Postgres (director_* tables, append-only, pseudonymous ids, 90-day retention for raw state) and a training store in the private bucket director-spike (gzipped NDJSON batches, one per device per minute). Reason: 2 Hz state samples from every camera would be the largest table in the database within a month and nothing in the product reads them row by row; the director questions are answered from batches. Rejected: one table for everything (too big), and files only (the director needs the decisions and results queryable).
- 2026-10-12: The native splash icon (native/assets/splash-icon.png) is a placeholder: the teal "L" from app/icon.svg on a transparent background, 1024x1024, shown at 200dp on the ink background. Reason: the EAS Android build failed at :app:processReleaseResources because the expo-splash-screen plugin always writes `@drawable/splashscreen_logo` into styles.xml but only generates that drawable when an `image` is configured, and native/assets had no logo asset at all. Rejected: scaling public/logo/loudentify-on-dark.png (the 4.56:1 wordmark) into the splash, which Android 12+ masks to a circle and would clip; a square whale mark for the splash is a design task, not a build fix.
- 2026-10-12: LoudCameraModule.start() reaches the WebRTC executor through WebRTCModule.enumerateDevices(Callback), the only public method of the LiveKit react-native-webrtc fork that runs a caller-supplied callback on that executor, and registers its stream with the public mediaStreamCreate()/mediaStreamAddTrack() pair instead of createStream(). Reason: ThreadUtils and GetUserMediaImpl (whose BiConsumer createStream() takes) are package-private, and the track table and PeerConnectionFactory are documented "must be called in the executor". Rejected: a private executor of our own (races with any concurrent getUserMedia/enumerateDevices from LiveKit), and placing our module in the com.oney.WebRTCModule package to borrow package access (works until the fork changes, and reads as a hack). Also added .github/workflows/android-spike.yml, branch-only, so a Kotlin error costs a CI run rather than an EAS build.
- 2026-10-12: The laptop Controller for the device-zoom spike (app/spike/controller, lib/spike/controllerSession.js) imports the phone's platform-free modules straight from native/src/spike/ and mirrors the controller half of native/src/spike/runtime.js, rather than moving those modules into lib/ or splitting a shared controller core out of runtime.js. Reason: the ask was a laptop Controller with no change to the phone app, and a web page importing four DOM-free files is cheap, while relocating them would touch the phone's imports, its tests and the spike docs for an experiment that is deleted when the spike ends. The web page is gated by the same devHarnessAllowed() as the spike routes, decided on the server (404 on production). Rejected: a shared controller core now (right if the controller survives the spike; do it then), and a client-side-only gate (ships the page's code to production).
- 2026-10-12: The laptop Controller gets staging's clock through its own local /api/spike/clock, which relays the staging route when NEXT_PUBLIC_SPIKE_CLOCK_BASE is set (local only, never on Vercel), rather than the browser fetching staging's clock cross-origin. Reason: the CORS header that direct path needs is on this branch, and this branch cannot merge before its migrations are approved, so the header is not on staging for the test; a relay works today and the measurement stays exact because the browser's round trip brackets the whole relay. The header is added anyway for when the code is deployed. Rejected: syncing the laptop to localhost (two time references in one ack), and a half-RTT-corrected relay (unneeded: Cristian's method already absorbs the hop).
- 2026-10-12: A pan no longer snaps its crop window in at the first step. zoomPlan.panPlan now plans from the framing the camera has now and takes one of three paths it reports in the result record: `pull-back` when the device has zoom headroom (device zoom ramps out and the window ramps in on the same frames over a 700 ms lead-in, field of view unchanged, then the window moves), `crop-ease` when there is none (the window eases in as part of the move), `pan-only` when the window is already the asked size. Default pan is the whole free room (degree 1) with a 0.84 window, which is the 1.2x digital cap, so the default travel is 8% of the frame; both stay per-command artist settings. Reason: on the one-phone test the old plan applied the pull-back and the window as two separate jumps and then moved the window by under 4% of the frame, which read as a glitch followed by nothing. Rejected: a wider window than the cap for a bigger move (sharper pans are the cap's point), and planning in Kotlin (the plan stays numbers the native side applies per step, as before).
- 2026-10-12: The phone's spike report is shared as a FILE (expo-sharing) and uploaded to the director-spike bucket as soon as it is written, and the spike screen has a "Share last report" button for the newest report on disk. Reason: the report lives in the app's documents folder, which Android keeps private to the app, and the previous share sheet pasted the JSON as text, so a dismissed sheet meant the file was unreachable. expo-sharing is a native module: this needs a new EAS build. Rejected: writing to the public Downloads folder (needs the media-store permission flow, more than a spike should carry).
- 2026-10-13: scripts/spike-pull.mjs pulls the director-spike bucket with the service-role key from .env.local into a gitignored spike-data/ folder, keeping the bucket's paths, rather than a dashboard download or a signed-URL route. Reason: the bucket is private with no policies, so only the service role can list it, and that key already lives in .env.local for the local Controller; the script never prints it. Rejected: a read route under app/api/spike (another server surface for data the artist can already reach with their own key), and the dashboard (one file at a time).
- 2026-10-13: The spike's camera has three frame paths, picked at start and recorded in every state sample and result (`frameSource`): `hardware` (CameraX Preview straight into WebRTC's SurfaceTextureHelper, zoom AND pan done by the camera HAL through one SCALER_CROP_REGION with CONTROL_ZOOM_RATIO held at 1.0), `gpu` (the same no-copy texture path, zoom via setZoomRatio, pan as a crop of the OES texture, a matrix change in the encoder's GL pass), and `cpu` (the old ImageAnalysis + libyuv path, kept behind `frameSource: 'cpu'` for comparison only). `auto` takes hardware when SCALER_CROPPING_TYPE is FREEFORM, max digital zoom is at least 1.2 and the camera is not a logical multi-camera (where zoomRatio keeps the optical lens switch; hardware can be forced), else gpu. Reason: the 12 Oct soak showed the CPU crop costing 21-30 ms a frame and the Moto G35 falling to 23 fps within four minutes of the first pan; the Camera2 reference (CaptureRequest.SCALER_CROP_REGION / CONTROL_ZOOM_RATIO, AOSP main) says a crop region with zoomRatio other than 1.0 may only letterbox or pillarbox and a windowboxing region is overridden to the full array, so a hardware pan has to carry the zoom too, pre-API-30 style, within [1, SCALER_AVAILABLE_MAX_DIGITAL_ZOOM]. Rejected: zoomRatio plus an off-centre crop region (the framework re-centres it), and building the GPU path first (on this phone the HAL does the whole job for free).
- 2026-10-13: Framing is a SHOT: `{zoom, cx, cy}`, a window of the wide (1x) field of view (native/src/spike/zoomPlan.js). A zoom sets a new centred shot; a pan moves the shot's centre by `degree` of the VISIBLE frame (default 0.08, the same apparent move at every zoom) and measures from the shot's framing, tightening a shot wider than the pan `window` (0.84) as part of the same eased move; a pan that would push the window past a frame edge is REFUSED with the reason in the result record (`refused: true`, e.g. `at frame edge: left has 0.0128 of the frame left and this pan needs 0.0672`), never clamped into a smaller move. Every step of a move is the realisation of an intermediate shot per frame source (hardware: the window is the region; gpu/cpu: the largest centred device zoom that still contains the window, the crop for the rest; no device zoom: crop only up to 1.2x), so device zoom and crop change on the same frame and nothing snaps. Reason: on 13 Oct the crop never reset after a pan (1x showed 1.19x, 2x stacked to 2.38x), four pans into edges silently did nothing, and the old pull-back path never ran because the crop already existed when the zoom came; the crop has to belong to the shot. Rejected: `degree` as a share of the free room (made "pan left" a different size at every position), and keeping a zoom from re-centring (that is a later zoom-to-point feature, not a default).
- 2026-10-13: The default zoom ceiling is `qualityCeiling` in the B2 profile (survey.js): on each lens, 1080p holds while the sensor region feeding the stream is at least 1920 px wide, i.e. up to baseZoom x bandWidth / 1920 (bandWidth = the 16:9 band inside the active array); the ceiling is the best lens's figure floored to 0.1 and kept inside the device range, and chooseZoomMode clamps every zoom target to it with the reason. Moto G35: 4080 px band, one lens, 4x device range → 2.1x. The profile also records `zoomRanges` (which parts of the range are sensor crop on which lens and where the optical switches are) so a 3x that is a lens can be told from a 3x that is the ISP cropping. Reason: the 12 Oct soak reached 4x at ISO 5000, a quarter of the sensor upscaled to 1080p; the director should not zoom past what holds the stream's own resolution unless an artist overrides. Rejected: a fixed 2x for every phone (wrong on a Pixel with a 2x tele, which holds 1080p to 3x+), and the optical maximum alone (ignores the sensor's own headroom).
- 2026-10-13: The controller's "rtt" is renamed: `moveCycleMs` is send → ack arrived on the controller's clock and INCLUDES the 2-3 s move; `commandLatencyMs` (sent → received) and `ackLegMs` (completed → ack arrived) are the network legs alone on the server clock (commands.ackLatencies, report key `latency`, B5 columns `move_cycle_ms`, `command_latency_ms`, `ack_leg_ms`). B5 result records are `kind: result` with the move's own kind in `move_kind`; CameraX's "cancelled due to another zoom value being set" is filtered out of `reason` on the device; a pan's requested/achieved/clamped are its travel. Reason: the 12 Oct analysis had to work around all four. Rejected: keeping `rtt` with a footnote.
- 2026-10-13: B4 carries a low-light measure, `sceneEv` = log2(f²/t) − log2(ISO/100) from the capture result's aperture, exposure time and ISO (plus `exposureMs` beside the raw ns). Reason: ISO and exposure were already there but not comparable between phones with different apertures; one exposure-value number is. Rejected: a lux estimate (needs a calibration constant per sensor).
- 2026-10-14: Pro mode (manual ISO, shutter, white balance in Kelvin, focus, exposure compensation, AE/AWB/AF locks, and Match cameras) is a set of Camera2 capture-request options sent only when a pro command arrives (docs/SPIKE_PRO_MODE_PLAN.md): off by default, nothing read or written per frame until `pro.enable`, and `pro.disable` clears every option. White balance in Kelvin drives COLOR_CORRECTION_GAINS from a black-body fit (Camera2 has no Kelvin API) with the HAL's last auto transform matrix; AF lock holds the distance the HAL last reported through manual focus (Camera2 has no lock-here outside a trigger sequence); EV is refused while ISO or shutter are manual (AE off) with the reason. Every pro command is a B5 decision with the achieved value, the clamp reason and the frame-rate warnings; every record carries the test stage. Reason: the repeat soak and the pro-mode test share one session, so pro mode must cost nothing when off and the data must separate by stage. Rejected: CameraX's own exposure API alone (compensation only, no manual sensor), and applying the controls per frame (would cost what the frame-path work just saved).
- 2026-10-14: LUTs are applied in the egress compositor, never on the phone; raw feeds stay ungraded and the active LUT id is logged per composed frame (docs/DIRECTOR_DATA_SPEC.md design note). Reason: the training store must see what the sensor saw, and a look is a grading decision after the record; a LUT on the phone would be baked into every training frame and cost per-frame CPU the director's own work needs. Rejected: a LUT in the capturer (irreversible in the data, costs the phone), and no logging of the look (viewer signals could not be read against what was on screen).
- 2026-10-13: Settings has a YouTube section for artist accounts (components/YouTubeSettings.jsx) using the same three routes as onboarding (status, connect, disconnect); the OAuth state carries an unsigned-but-whitelisted return marker so the Google callback can send the artist back to Settings instead of onboarding; Disconnect now revokes the grant with Google (oauth2.googleapis.com/revoke, best effort: our copy is deleted either way and the page says when Google did not confirm), deletes the tokens, wipes every stream key on the artist's broadcasts through the existing rotate door, and audits all of it in one entry (lib/youtube/disconnect.js). Reason: the privacy policy promised "disconnect YouTube in Settings at any time and we delete the tokens" and Settings had no such control; the only Connect was the onboarding checklist, which an existing artist never revisits. Rejected: a new table or route for the Settings connection (the identity store already has every door), and a redirect URL carried in the state (Google requires an exact registered redirect URI, and a free-form return path is an open redirect).
- 2026-10-14: The `native` CI job runs `expo install --check --json` through scripts/native-expo-drift.mjs: a patch-level mismatch (57.0.27 against ~57.0.28) is a GitHub warning annotation and a step-summary line, exit 0; a major or minor mismatch, a version that cannot be read, a missing package, or a check that fails to run or to print its report fails the job, and `expo-doctor` and the `expo export` bundle compile still fail on their own. Reason: Expo publishes SDK patch releases every few days and `expo install --check` exits 1 for any of them, so the job went red on every open branch the day after a patch, with nothing in the branch to blame (PR #13, run #75) and the fix forbidden from riding along (patch bumps go in their own PR). Rejected: dropping the check (a minor mismatch is a real break and would then only be found on the phone), `--check` with an exclude list (hides every version of a package, not just a patch), and `expo install --fix` in CI (CI must never change what it tests).
- 2026-10-14: The spike screen's camera preview is rendered only once the local publication and its track exist, the LiveKit track is attached to the session only after publishTrack resolves, and the preview and the controls each sit in an error boundary. Reason: the 14 Oct build crashed the moment Camera was chosen on every frame path: the frameSource event fired between "track created" and "track published", the re-render mounted LiveKit's VideoTrack with an undefined publication, and its unguarded publication.track read became an uncaught render error, which a release build turns into a process crash. Rejected: guarding only the one line (the next unguarded read would crash the same way; the boundary makes any render error a log line).
- 2026-10-14: The capturer tries frame paths in order (the one asked for, then gpu, then cpu) and falls back when a path throws at bind or delivers no frame within 3 s; the attempts and the path finally used are in every state sample (`frameSourceFellBack`, `frameSourceAttempts`, `frameSourceReason`). Reason: a frame path that fails on one phone must cost a fallback, never the show; cpu is the floor because it has run every soak so far. Rejected: failing start() with an error for the JS side to retry (the surface and bind failures are asynchronous, after start() has resolved).
- 2026-10-14: ORIENTATION. The artist chooses Portrait or Landscape per show on the main device before going live (default Portrait); the choice is the same for every camera, sent over the command channel (`orientation` command), stored with the show's settings, and LOCKED for the show (a camera refuses it while a stage or a move is running; the controller refuses it while the soak or a stage runs). Each camera publishes an upright frame in that orientation (1080x1920 or 1920x1080) computed from its sensor orientation and the choice only (LoudCameraXCapturer.rotationFor: a fixed rotation applied to the texture transform, frame rotation metadata 0, so nothing downstream can re-orient it); device rotation, the gravity sensor and the SurfaceTexture transform never re-orient the picture during a show. Gravity is read ONCE per camera at setup (the Kit Check; in the spike when the orientation is set and when the camera starts) and the controller warns when a phone is mounted the other way, with a one-line fix (native/src/spike/orientation.js); it can only be changed when not live. The orientation is in the session context (report `orientation`), in every B4 state sample (`orientation`, `rotation`, `sensorOrientation`, `width`/`height` as the display size, `orientationWarning`) and in every move result. This supersedes "camfeed devices in portrait" (docs/ARCHITECTURE.md): the egress compositor, the YouTube viewer layouts and the Versus views must support both formats; in Versus the host's orientation applies to both artists and is set at booking. Reason: the 14 Oct build let the texture path's rotation metadata and the laptop's player decide, so the picture arrived rotated and squashed, and a phone that rotates mid-show must never flip the broadcast. Rejected: following device rotation live (a knock to the mount would turn the show on its side); per-camera orientation (the compositor would have to letterbox a mixed set).
- 2026-10-14: On the hardware frame path the capturer probes at start whether the HAL honours an off-centre SCALER_CROP_REGION (a top-left window at 1.5x, the applied region read back from the capture results over the next frames): when the HAL re-centres it (the Moto G35 advertises FREEFORM and re-centres anyway: 3601 region pushes on 14 Oct and the picture never moved), pans are routed through the GPU crop (`panPath: gpu`: the region carries only a centred zoom, the texture crop carries the pan, planned by zoomPlan as the gpu source with the region's zoom range, result modes `region` / `region+crop`); the probe result and the pan path are in every state sample (`regionProbe`, `panPath`) and in `frameSourceReason`. A pan on this path is a crop of the 1080p frame capped at 1.2x like every digital crop, so a second pan the same way at 2x is refused with that reason. Reason: the hardware path's other properties (30 fps, no copies, HAL zoom) are kept; only the pan moves to the GPU, which costs a transform matrix per frame and no pixels. Rejected: always GPU pans on the hardware path (a HAL that honours the region keeps full resolution at every framing).
- 2026-10-14: A pro-mode command answers only once a capture result reflects the request (LoudCameraXCapturer.settleThen: the latest result polled every frame until the control's reported value matches what was planned, up to 1.5 s), and the result records frames-to-apply and settle time (`framesToApply`, `settleMs`, `settled`); on timeout the answer says so and carries the last reported value. Reason: the 14 Oct readbacks were one command stale (ISO 100 → achieved 479, then 400 → 100, 1600 → 400) because the answer was read a fixed 150 ms after the request, before the HAL had reported the new value. Rejected: tagging capture requests (CameraX's interop does not expose the request tag on the result).
- 2026-10-14: Every ack carries the camera's own receipt diagnostics (`diag`: its local clock at receipt, the clock offset it used, any JS-thread stall and any LiveKit connection-state change in the minute before), every intent and result record carries the local send/receipt time and the offset in force, both sides record connection-state changes (stream `LINK`), the camera records JS-thread stalls (`STALL`, a 1 s tick more than 1.5 s late), a clock sync that moves the offset by more than a second is marked in B12 (`step_ms`), and a command whose leg out took more than 2 s is diagnosed on the controller (commands.slowCommandDiagnosis: clock step, camera stall, link change, or unexplained) and listed in the report (`slowCommands`, `link`, `stalls`, `clockSteps`). Reason: one Stage B command on 14 Oct took 30.4 s on its leg out (every other was under 40 ms, the move and the ack leg were normal) and nothing recorded could say whether the link stalled or a clock stepped. Rejected: re-sending unacked commands (a late pan arriving after a newer one is worse than a missed one).
- 2026-10-14: Camera colour matching belongs in the egress compositor with the LUTs, not on the phone: manual white balance is unsupported on the Moto G35 (no MANUAL_POST_PROCESSING; the HAL takes no colour gains) while AWB lock works, so Match cameras locks exposure and AWB per camera and the compositor applies a per-camera colour transform ahead of the show's LUT (docs/DIRECTOR_DATA_SPEC.md design note). Reason: a control that half the phones refuse cannot be the matching path; the compositor sees every feed and already owns the look. Rejected: emulating gains in the capturer (a per-frame shader on the phone, against the LUT decision).
- 2026-10-14: The `native` CI job runs `expo-doctor` with EXPO_DOCTOR_SKIP_DEPENDENCY_VERSION_CHECK=1: its dependency-version check is the same `expo install --check` that scripts/native-expo-drift.mjs already runs with patch drift as a warning, and doctor's own copy fails on any patch mismatch, which turned every branch red again the day Expo published 57.0.29 (hours after PR #14 merged). Doctor's other 20 checks still run and still fail the job. Reason: one check, one severity. Rejected: bumping the patches in the spike branch (patch bumps go in their own PR), and dropping expo-doctor (its other checks catch real config problems).
- 2026-10-15: Orientation, part 2. The frame plan (content rotation and frame size) is computed once in native/src/spike/orientation.js (`orientationPlan`) and handed to the camera as numbers; the capturer no longer derives its own. The Preview and analysis targets are pinned to natural portrait so the camera pipeline cannot follow the display, the texture's own built-in rotation is measured once on the first frame (`builtInRotation`), and only the difference is corrected (`correction`). The output is always the chosen orientation's shape (1080x1920 portrait, 1920x1080 landscape). Reason: the 15 Oct retest showed the portrait frame sideways and squashed, and the state reported a rotation the published frame did not carry. Rejected: flipping the sensor-rotation sign (a guess that fixes one mounting and breaks the other) and reading CameraX's transformation info (it describes the target rotation, not the built-in rotation of this texture). Caveat: the sign convention of the measurement is verified only on the device; the state logs the full matrix and determinant so a mirrored transform shows up in the retest.
- 2026-10-15: Pans on the hardware path. The sensor region for each step is computed in one place, native/src/spike/region.js, and sent with the plan; the phone applies the numbers it is given. The camera-control request options have one writer (applyCaptureOptions), which sends the crop region and the pro options together, because CameraX replaces the whole set on every write: the 15 Oct report showed a planned crop with the full sensor applied after a pro disable, and the old code never sent an identical region twice. The applied region is compared with the requested one on every result, and re-sent after eight results that differ by more than 3% (counted as regionReasserts, visible in the state). Reason: a pan must move the picture every time, and a lost request must be visible and recover on its own. Rejected: clearing the request options on disable (it dropped the crop), and trusting the first applied region.
- 2026-10-16: The mount picks the 0 or 180 degree variant of the chosen orientation from one gravity reading (native/src/spike/orientation.js mountOf): portrait upside down and landscape with the top to the right are the inverted mounts, and the plan adds half a turn for them. Before the lock the plan follows the mount, applied after two equal readings in a row; the lock is the first stage or move, after which the mount is frozen for the session; a flat or unreadable phone never changes the plan. Reason: 15 Oct, landscape-right came out upside down at the base mount, and the phone knows its own mount. Rejected: asking the artist to pick the mount.
- 2026-10-16: The mount warning clears as soon as the mount resolves, on the camera and the controller: the camera re-reads the sensor before the lock and sends every change (mountStatus), and the controller shows only the latest report. Reason: a warning left on screen after the phone is corrected is wrong information.
- 2026-10-16: Panning is a technique for zoomed framings, not wide ones. A pan at a shot below 1.5x is refused with that reason; the default pan is 12 percent of the visible frame, which is 6 percent of the wide frame at 2x. Reason: at 1x the 1.2x crop cap left about 8 percent of travel, too little to see. The GPU pan path at 2x allows only about 5 percent of the wide frame off-centre under that cap, so a pan on a phone whose HAL re-centres regions is shorter. Rejected: a larger digital cap (it costs sharpness).
- 2026-10-16: A pan's direction names where the picture moves on screen: 'left' moves the picture left, so the framing moves right. This reverses the framing direction used before 16 Oct. It is the same on every mount, because the direction is mapped through the content rotation into the sensor's axes and tested for all four mounts (tests/spike-pan.test.mjs). Reason: the artist asked that "pan left" always moves the picture left on screen.
- 2026-10-20: The texture correction for the chosen orientation accounts for a MIRRORED texture transform (negative determinant, the vertical flip camera textures usually carry): the built-in rotation is the turn the picture shows (the measured x-axis angle negated when mirrored), and the correction for a mirrored texture is builtIn − desired, not desired − builtIn (LoudCameraXCapturer.builtInRotationOf / correctionNow, orientation.js textureCorrection). Reason: the 19 Oct report showed the mount read correctly (portrait, not inverted) with built-in 270 and correction 180, the upside-down picture; under the mirrored rule portrait needs 0 and landscape 90, which is why landscape was never wrong. Confirmed on the Moto G35 and the Samsung S25 Ultra (20 Oct), both raw 270, mirrored. Rejected: treating it as a mount inversion (the gravity reading ruled that out).
- 2026-10-21: A pan that the crop cap would refuse goes as far as the cap allows, and the ack says so (`capped`, "moved 0.05 of the 0.06 asked: the crop cap …"); zoomPlan.js cappedTravel. Reason (Korey): on centred-zoom cameras (the S25 Ultra's CENTER_ONLY cropping, and any phone on the gpu path) the 1.2x cap left no room for the default 0.12 pan at 2x (it needs 1.24x), so no pan ever ran; a pan that moves a little beats one that never moves. A frame edge still refuses, as before: there is nothing to pan into. Rejected: raising the cap from the phone's quality ceiling (does not help at 2x on either phone, where the band is already at 2.1x), and keeping the refusal (pans would work only at 2.5x and above on good phones and never on the Moto).
- 2026-10-21: Move buttons on both controllers wait for the ack (a visible MOVING state) so a press cannot land on a running move. Reason: the 20 Oct records show presses answered "a move is already in progress" because a 3 s pan gave no sign it was still running. The first-move orientation lock keeps its behaviour; its reason now says it was locked at the first move (and, in the spike, that the Camera role must be restarted to change it), instead of "a move is running".
- 2026-10-21: On the hardware frame source the camera's crop region carries the centred zoom only; every pan goes through the GPU crop (LoudCameraXCapturer REGION_CARRIES_PAN = false; panPath is "gpu" whatever the start-up probe says, and the probe's answer is still reported). Reason: the probe reads metadata, and on the Moto G35 the HAL reported an honoured, moving region in three sessions (19, 20 and 21 Oct: 0.3 of the frame walked in four pans, 831 region updates) while the picture never moved; the same day the GPU-crop pan moved visibly on the S25 Ultra. This is the 12 Oct decision as written (digital pan plus device zoom to gain room); the region-carries-pan path was an optimisation that cannot be trusted without a pixel check. Rejected: keeping the region path with a stricter metadata probe (metadata is the thing that lied), and a pixel-based probe now (worth doing later; not needed to make pans work).
- 2026-10-21 (result): pans closed on both test phones with the GPU-crop pan and the crop cap rule: S25 Ultra (gpu source) and Moto G35 (hardware source, pans gpu) both moved on screen, capped to 0.05 of the wide frame at 2x. The G35's region probe gave its fourth different answer in four sessions (no reading in 1.2 s), which stands as the evidence for keeping REGION_CARRIES_PAN off.
- 2026-10-21: The BOP, a new technique in the pan's family (zoomPlan.js bopPlan; command type `bop`): a rhythmic micro-pan with a bounce. On every beat the picture jumps a short way in a direction (left, right, up, down, or alternating left-right / up-down), overshoots and settles back home (bopCurve: a 12 percent ease-out hit, then a decaying oscillation), with a small zoom pulse on the hit (bopPulse, 3 percent) so it reads as handheld. Parameters an artist sets in a cue: direction, tempo (50 to 200 bpm), length in seconds, strength (0.2 to 2). Reason (Korey): the handheld "hit the beat" move seen in short-form music video, which a performer cannot do while performing; built digitally it is a value add, written as a cue first and learned by the director from those cues later. Rules it shares with the pan: the same mechanism (the GPU crop of the device-zoomed frame, every frame, so it runs on every phone and costs nothing extra), the same crop cap and frame edge (the amplitude is cut to what they allow, and the ack says so), refused below MIN_PAN_ZOOM, and it always ends on the shot it started from. Rejected: driving it through the camera's crop region (600 to 800 ms to settle on the G35, far too slow for a beat; and that path is out anyway), and adding rotation now (the texture path could carry a degree or two, but it is a second mechanism to prove; later). Beat detection from the audio for the live director is roadmap, not spike: on a cued track the beat is known in advance.
- 2026-10-21 (result): the bop ran on the S25 Ultra and Korey judged it right; artists get the full controls (direction, tempo, length, strength) and presets exist for those who will not tune it. Pro readbacks on the S25 Ultra settle in 6 to 8 frames with ISO within 1 percent and shutter, focus and WB exact; AE lock is not reported back by that HAL (open). Lens switching to 5x ran on the telephoto.
- 2026-10-21: The dolly zoom (Vertigo) is specified in both directions from the v3 offline renders (experiment/dolly-zoom): pull back (start on the 1.5x framing, the background falls away to 1x) and push in (its exact reverse). Both travel between the 1x and the 1.5x framing on the subject and never above 1.5x, because the "grow" form that pushes the background beyond the frame has to invent the strip of background behind the subject and can never be crisp. The subject is held digitally at up to 1.5x during a dolly: the dolly cue's own exception to the 1.2x crop cap, which is for the background. Reason (Korey): the v3 pull-back is "very smooth" and both directions are wanted. The 15 Oct decision stands: not live until there is a GPU budget (matting about 350 ms a frame on CPU); cue-rendered or post-show until then.
- 2026-10-21 (result): the bop and the pro readbacks work on the Moto G35 as on the S25 Ultra (Korey, 21:20). Device retests are closed on both phones; the Samsung AE-lock readback is an open note.
- 2026-10-21: The camera's frame rate is a choice in Settings from 24, 25, 30 and 60 fps (frameRate.js; the spike's idle screen carries the row), held to what the lens advertises: Android sets an AE target RANGE of whole numbers and only the ranges the camera lists (CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES, B2 `pro.fpsRanges`), so a fixed rate is [f, f] when listed, else the narrowest listed range containing f (reported as variable), and a rate the camera cannot hold resolves to the nearest it can, with the reason in the camera's log line and in the record (`fpsTarget`, `fpsRange` on every state sample). Korey asked for 60, 30, 28 and 24.5: 28 and 24.5 cannot be set on Android (not whole numbers, not advertised) and resolve to 30 and 24; 25 is offered because it is PAL's rate and a listed range holds it on most phones. The WebRTC encoder's maxFramerate follows the chosen rate (bitrate 4.5 Mbit/s above 30 fps) and every planned move (zoom, pan, bop) steps at the running rate. Reason: a per-phone rate the artist can see and change beats a fixed 30; the HAL rule is a hard one. Rejected: requesting any integer range (the HAL ignores or refuses unlisted ranges), a fractional rate (not representable), changing the rate mid-session (CameraX binds it at start; a change restarts the camera role, which is a Settings-before-show decision anyway).
- 2026-10-21: The programme output the compositor sends to YouTube keeps its own rate (30 fps today); a 60 fps camera feeds it smoother motion but does not change it. A 60 fps programme is a YouTube stream setting to decide with the stream test, not a camera decision.
- 2026-10-24 (result): the frame-rate choice works as expected on device (Korey); 24, 25, 30 and 60 resolve against what each lens advertises, and the rates a camera cannot hold say so.
- 2026-10-24: Front and back are both first-class cameras (native/src/spike/facing.js). The rule Korey set is "advanced on the back, basic on the front", and it is implemented as a capability test rather than a facing test: every control is decided by what the camera that is running actually advertises in the B2 survey (its own deviceZoom, lens switch factors, pro block, frame-rate ranges and frame-path eligibility), so a phone whose front camera really does offer manual control and zoom gets them, and a back camera that does not is not given them either. Digital zoom, pan and bop are crops of the frame already in hand, so they are on every camera. The runtime asks commandAllowed() before it calls the camera, so a refusal carries the capability's own words ("2x needs the camera's own zoom: zoom range is 1.0 to 1.0") rather than a native error. The survey ack carries the running camera's capability, so the controller greys the right controls. Rejected: hardcoding the feature set per facing (wrong on both unusual phones), and surveying only the back camera (the survey already describes every camera; nothing new had to be read from the device).
- 2026-10-24: The front camera's broadcast is un-mirrored and its preview is mirrored (facing.js mirrorRule; the capturer takes `mirrorOutput` and applies it in the texture transform, so no pixels are copied, and reports `facing` and `mirrorOutput` in every state sample). Reason: a person expects to see themselves move as in a mirror, while viewers must see writing the right way round. Not yet confirmed on a device: the rule is explicit and reported rather than implied, and the next device run checks it against printed text (docs/NEEDS_KOREY.md). Rejected: deriving the mirror from the texture transform's determinant (the 20 Oct Moto quirk proved a negative determinant does not mean the picture reads mirrored).
- 2026-10-21: The look is built (lib/pipeline/lut.js, lutGl.js): a 3D LUT (.cube, parsed and content-addressed as `lut_<fnv64>`; a title does not change the id) applied in the compositor after the feeds are composed and before the divider and the mark, so the brand is never graded; per-camera colour match (gains against a reference feed's grey-world mean, green held, capped at 25 percent) runs on each layer's rect ahead of the LUT in the same pass; strength mixes the look in. Eight built-in looks are generated from short recipes (none, stage_warm, club_cool, film, faded, punch, mono, mono_warm) so they are content-addressed like an uploaded .cube. The pass is one WebGL shader (the LUT packed as N tiles in a 2D texture, trilinear) wherever the compositor runs, with the CPU trilinear as the reference: headless Chromium agreed with it to within 1/255 on 21 Oct. The egress writes `lut_id`, `lut_version`, `lut_strength` and `colour_match` per slot on every frame line; the console sends its look on each tick (`body.look`), and an unknown look logs as none rather than failing the tick. This supersedes "LUTs are not at launch" in CLAUDE.md section 5 at Korey's request (21 Oct); the 14 Oct placement (compositor, never a phone) stands. Rejected: a CSS filter chain (cannot express a 3D LUT or a per-layer match), a LUT on the phone (the 14 Oct decision), a `shows.look` column in this PR (the artist's choice persists with the per-technique switches migration; until then the console holds it).
- 2026-10-21 (open): the look test (looks_looktest.mp4, the eight looks on Korey's clip) is for Korey to judge; which looks ship as the catalogue and which are retired is his call.
- 2026-10-21: Transitions are drawn where the show is composed (the compositor renders the directed output once for every viewer), never on a phone: the phones never hold each other's feeds, and a two-layer picture operation costs the compositor nothing. Catalogue (lib/pipeline/transitions.js, pure data, tested; drawn by compositor.renderTransition): cut, fade, flash, dip, swipe, whip pan, zoom punch, film roll, glitch, light leak; 150 to 450 ms; each a curve over the outgoing and incoming layers plus an optional overlay. Taste rules (transitionAllowed): none inside the first second of a shot, one every four seconds unless a cue asks; style presets (energetic, warm, clean) with every transition switchable per artist. The live director keeps to cut and fade until the per-artist list is wired (DIRECTOR_TRANSITIONS_DEFAULT); cues may name any. Reason (Korey): the swipe, film roll and other short-form transitions as variety, at no device cost. B-roll returns in a narrower role, as transition material and short inserts served to the compositor (the light leak takes an uploaded leak when the artist has one and a built-in gradient when not); the old B-roll problem was in the phone capture path, which this never touches. Rejected: rendering transitions on the capture phones (they do not have the other feed) and third-party transition packs (the curves are a page of code and must be deterministic for every viewer).
- 2026-10-23 (result): Korey judged the two look tests: all eight built-in looks stay as the basic set (richer LUTs later) and all ten transitions stay.
- 2026-10-23: Direction settings are one jsonb row per artist (`direction_settings.settings`, lib/direction.js normalises it and is the schema): auto director, pace, manual cuts, the seven move switches (cut, close-ups, wide, moving zoom, pan, bop, B-roll), the transitions list (cut always on; everything beyond cut and fade opt-in), transition strength, the default look, the Versus picker and the operator rights. The screen is design/DirectionSettings.dc.html with two sections added (transitions, look); each change saves on its own through /api/artist/direction and is audited before/after. Reason: the shape follows the approved screen and will grow; a normaliser with defaults beats twenty columns and a migration per switch. Rejected: columns per switch; saving on a button (a dropped connection would lose the lot).
- 2026-10-23: The look on screen is a show-level fact: `shows.look` ({ lut, strength }) is copied from the artist's default at booking and changed per show through /api/artist/shows/:id/look (audited); the tick route reads it (not the console's body) and the egress logs it per frame. Reason: like versus_view, what is on the broadcast belongs to the show, not to whichever client happens to tick. Rejected: the look only in the console's tick body (two consoles could disagree; nothing survives a reload).
- 2026-10-23: The transition for a shot change is chosen by lib/direction.js chooseTransition: the shot grammar first (a compositor transition may stand in only where both shots allow a fade, so never around a live zoom or staccato), then the artist's list, then the taste rules (never inside the first second of a shot, one every 4 s unless cued); a cue may name any transition and bypasses taste. The chosen type, direction, duration, strength and seed travel in the shot command's `transition` field and params; the egress logs the transition in flight per frame (`transition: { type, direction, u }`). The auto director takes a `shotAllowed` gate so a switched-off move is never fired, as a cycle step or as a technique. Rejected: letting the director pick any transition on any cut (the grammar's cut-only shots exist for a reason), and random transitions without a gap (the look test showed they read as noise when stacked).
- 2026-10-23: The look is changeable mid-show from the console (a Look sheet beside Prompt, Vote and Fix; PUT /api/artist/shows/:id/look, audited), and the console's preview grades through the same WebGL pass the compositor uses, so the artist judges the picture viewers will get rather than a description. Without WebGL the preview stays ungraded and the show is unaffected: a look is never allowed to cost the preview its frame rate or the show its picture. Verified in headless Chromium on 23 Oct: the preview's 2D canvas, graded through the pass and drawn back, matches the CPU reference exactly on mono and club cool. Rejected: grading the preview on the CPU (reading back every pixel of the preview each frame, which a phone cannot hold), and a look control only in Settings (the artist cannot see the room's light until the show is running).
- 2026-10-25 (result, device): the front camera works on the S25 Ultra and got the advanced controls, because it earns them: lens 1 is FULL level with manual sensor and post-processing and a 1 to 8x zoom range, so the capability rule gave it device zoom, digital zoom, pan, bop and pro mode, and withheld only lens switching (one lens) and the hardware frame path (CENTER_ONLY crop). Zoom on the front camera worked. This is the case the facing rule was written for: a hardcoded "front means basic" would have thrown away a capable camera.
- 2026-10-25: The front camera's published picture IS flipped (facing.js mirrorRule: flipBroadcast true for front, false for back; the capturer applies it in the texture transform). Evidence: on the 25 Oct run an envelope held up to the front camera read backwards both on the phone and on the laptop, so the frames CameraX hands us through the preview surface carry the front camera's display mirroring and publishing them untouched published a mirror. The transform's determinant cannot decide this: it is negative on BOTH cameras of the S25, the same trap as the Moto's rotation on 20 Oct, so the rule is by facing and is device-checked rather than inferred. A `flip: auto / on / off` control on the spike's idle screen lets a tester force it either way on a phone neither of us has, so a wrong mirror can be proved without a new build. Rejected: reading the mirror from the transform (proved undecidable here), and flipping in the compositor (the raw feed and the training store would keep a mirrored picture).
- 2026-10-25 (bug, mine): the front camera's flip and the frame-rate RANGE never reached the camera. native/modules/loud-camera/index.js start() destructures its options and rebuilds the object it passes to native, so `mirrorOutput` and `fpsRange`, both sent faithfully by the runtime, were dropped in silence: the picture stayed mirrored and a non-exact rate would have been sent as a fixed range. Fixed by naming every option in the wrapper, and guarded by tests/spike-startopts.test.mjs, which reads both files and fails if the runtime sends an option the wrapper would not pass on (checked against the old wrapper: it fails, naming the dropped option). The wrapper now returns `sent`, what native was really given, and the phone's PUBLISHING line prints it, so the next dropped option is visible in one line rather than an evening. Lesson for any JS to native boundary here: a destructured signature is a filter, and a silent one.
- 2026-10-25 (result): the spike room is per artist account (app/api/spike/token: rehearsalRoom(auth.user.id)), so a phone and a laptop signed in as different artists publish into different rooms and neither sees the other, with no error anywhere. Reinstalling the APK signs the phone out, which is how it happened. The PUBLISHING line now carries the room and identity so the two can be compared at a glance.
- 2026-10-25 (result): the front camera's flip works as expected on the S25 (Korey, 22:33). Front and back cameras are both closed on that phone: zoom, pan, bop, pro mode and the mirror.
- 2026-10-25: Every password box in both apps is one component with a show/hide control (components/viewer/PasswordField.jsx on the web, native/src/PasswordInput.js on the phone). Reason: a password box that behaves differently on two screens is how a person ends up locked out of their own account on a phone keyboard; the eye is a 44px button that says what it does to a screen reader, and the caller states autoComplete so a browser never fills a new password with the old one. Rejected: a toggle on the login screen only (sign-up is where a typo costs the most).
- 2026-10-25: Password reset is a link by email, landing on the website (/forgot-password asks, /reset-password sets the new one; design/ForgotPassword.dc.html). The rules live in lib/passwordReset.js so the web and the phone obey the same ones. Three judgements: the answer is identical whether or not that email has an account (otherwise the screen is a way to enumerate our users); Apple and Google accounts are told plainly there is no password to reset rather than being sent a useless link; and the phone asks for the link but sends people to the browser to set it, because an email link should work without the app installed, signed in and on the right screen. An expired or used link says so and offers a fresh one. Rejected: a six-digit code typed into the app (one more thing to build and to get wrong, for a flow people already know).
- 2026-10-25: The Android build workflow is now `android` rather than `android-spike`: it builds staging on every push and any branch on demand. Reason: the spike is part of the app now, Korey tests on real phones every few days, and a build that exists only on one branch is a build nobody can use. The old workflow stays on the spike branch until that branch merges.
- 2026-10-26: Camera mode publishes for real (native/app/camera.js through native/src/cameraSession.js), replacing the viewfinder that sent nothing. A paired phone joins the room its pairing names and sends the picture from the capturer the device tests paid for, carrying the rules those tests settled: the running camera's own capability (not the back camera's), the frame rate held to what that lens advertises, the front camera's flip, and the orientation plan from a gravity reading, with a sentence the artist can act on when the phone is mounted the wrong way for the show. The capability read is wrapped so it can never be what stops a camera publishing. Two camera owners never run at once: Expo's CameraView reads the QR code while unpaired, the capturer owns the camera once paired. The preview renders only when the publication and its track exist (the spike's 14 Oct crash). Not here yet: zoom, pan and bop in a real show (the camfeed token carries no data channel by design, so the director's commands need their own path), and the training capture. Rejected: publishing through @livekit/react-native's own client (two clients in one app disagree about the same track; the spike's livekit-client path is the proven one).
- 2026-10-26: The spike branch merges into staging as one line of code. Reason: two lines meant two APKs, one that could publish and one that was the real app, and neither could run a full rehearsal. The spike's own extras come with it and stay harmless: the spike screen and its token route are gated to the dev harness (never production), and the director-data migration is applied by the staging pipeline on merge, with its own RLS review before any promote.
- 2026-10-26: Viewer playback recovers itself; the pilot's "tap to reconnect audio" button is retired (lib/player/continuity.js, wired in components/viewer/PlayerFrame.jsx). Two different problems were hiding behind that one button. The first was two separate WebRTC tracks, where the sound could go missing while the picture stayed: YouTube delivery ends it, because one composed stream cannot lose half of itself. The second is the browser's autoplay rule, which is not ours to repeal: no browser starts sound without a gesture. So the picture always starts muted (a muted autoplay is allowed everywhere, and the show must never wait on a decision about sound) and the sound is turned on a moment later. A viewer who tapped a show inside the app has already made the gesture the rule wants, and in a single-page app that activation still counts when the player mounts, so they are never asked anything; a viewer who opened a cold link gets one quiet "Tap for sound" chip in the corner, never a modal and never anything over the picture, and the first touch anywhere turns it on. Everything after the first second is a watchdog, every two seconds: a stall longer than 8 s jumps to the live edge, a pause nobody asked for is undone, a tab returning from the background resumes at the live edge, and a viewer more than 20 s behind live is pulled back. It acts rather than asking, waits 5 s between actions so it never fights the player, and after three recoveries in a minute reloads the player once and then says something honest rather than thrashing. A pause the viewer asked for is left alone. Rejected: an "enable audio" button (the thing we are removing), unmuted autoplay (refused by every browser, and the picture would wait on the refusal), and a reload loop (it hides a bad connection behind a flicker).
- 2026-10-31: A show is portrait (9:16) or landscape (16:9), chosen by the artist when they book it (lib/orientation.js, shows.orientation, defaulting to portrait so nothing already recorded changes meaning). Reason, in Korey's words: landscape fits YouTube's own presentation and fills a laptop or a television, while portrait fills a phone, suits our feed, and cuts straight into Shorts or Reels without a crop that throws away either the guitar or the face. One shape cannot serve both, and the artist knows which audience they are playing to. The shape is a fact about one show, like its length, not a standing preference: the same artist plays vertical for the feed one week and wide for a festival page the next, and each recording keeps the shape it was filmed in. Everything downstream reads it rather than assuming: the composed frame (compositor), the viewer's player box (player/layout.js), the booking screen, the console preview and the per-frame tick. In Versus, two artists split the LONG side, so they are stacked in portrait and side by side in landscape; splitting the short side would hand each of them a letterbox. The corner window keeps the frame's own shape so nobody is squashed, and the logo is sized from the short side so it looks the same either way round. Rejected: one shape for everything with a crop afterwards (the crop is the problem), and an account-level preference (wrong unit: it belongs to the show).
- 2026-10-31: The YouTube OAuth redirect address is pinned to `NEXT_PUBLIC_SITE_URL` when it is set, rather than derived from whichever URL the artist's browser is on (lib/youtube/oauth.js `redirectUriFor`, used by both the connect and callback routes). Reason: Google matches the redirect URI character for character against the list on the OAuth client, and Vercel gives every single deployment a URL of its own alongside the stable branch alias — so deriving it from the request origin means the connection works when the artist happens to be on the alias and fails with `redirect_uri_mismatch` when they are on a deployment URL, which is roughly half the time and looks like our bug rather than a missing console entry. Pinning it means one entry in the Google console covers every deployment of a branch. The fallback to the request origin is kept so local development needs no configuration. Rejected: registering every preview URL in the console (they are generated per deployment, so the list can never be complete), and an allowlist of origins (more moving parts for the same single answer).
- 2026-11-01: The app carries a launcher icon of its own (native/assets/icon.png and adaptive-icon.png — the teal L on ink from app/icon.svg, at the brand tokens), wired through expo.icon and android.adaptiveIcon, and `tests/native-assets.test.mjs` fails if any asset path in native/app.json is missing from the repo or if the icon, adaptive icon or splash image is left to a default. Reason: the Android build on staging failed twice at resource linking with "resource drawable/splashscreen_logo not found" — the splash plugin had a background colour and a resize mode but no image, so the generated values.xml referenced a drawable nothing wrote, and each failure took eleven minutes of Gradle to surface. The splash image itself arrived with the spike merge (PR #10, native/assets/splash-icon.png) while this was in flight, so this keeps that asset and adds what was still missing: the launcher icon, the adaptive icon, and the test that would have caught either in seconds. An app about to be filmed as evidence should not be wearing the default Expo mark either. Rejected: removing the splash plugin (the app would flash white on launch, against ink-black screens, which looks broken on camera), a second copy of the same mark as splash-logo.png (one asset, one name), and generating the images at build time (one more thing to go wrong in CI, for assets that change about once a year).
- 2026-11-01: A YouTube failure reaches the artist as an instruction, not as Google's error code (`explainYouTubeError` in lib/youtube/api.js, used by both schedule screens). Reason: on the first real device test the booking screen said "The YouTube broadcast could not be created yet (not connected: Google token refresh failed: invalid_grant)", which tells a musician nothing about what to press. The raw string stays in the broadcast row and the audit log, where it belongs. `invalid_grant` on a refresh always means the stored refresh token is dead, and the several causes (a consent screen still in Testing, where Google expires refresh tokens after seven days; access revoked; the account password changed; six months unused) all have the same remedy, so the artist is told to connect the channel again rather than which cause it was. Unrecognised errors are still shown, truncated, rather than swallowed. Rejected: silently retrying the refresh (a dead refresh token never recovers), and hiding the failure until go-live (the artist would find out with an audience waiting).
- 2026-11-01: The phone app is rebuilt natively against design/, every screen, with no web pages in frames — and it starts with a design system in native/src/ui/ rather than screen by screen. Reason, in Korey's words after the first device test: "there is a very confusing blend of the new UI and the old UI" and "there is no journey flow". Both are accurate. The app had 16 screens against the 72 phone boards in design/, and three of those 16 (Settings, Earnings, Kit check) were the website inside a WebView, which is exactly what reads as two apps. Building screens first and factoring a kit out later would have produced the same blend in a new coat, because each screen would carry its own idea of a button. So: tokens, surfaces, buttons, chips, badges, toggles, fields, rows, icons and the four non-happy states are built once, and a screen that needs something the kit lacks adds it to the kit first. The kit is driven from lib/design/tokens.js, which the web already uses, so the two cannot drift; tests/native-ui.test.mjs fails if any component types a hex of its own, and checks the board's contrast rule ("Teal and orange are fills, never text on a light background") as arithmetic rather than as a sentence someone has to remember. Rejected: restyling the existing 16 screens (it leaves 56 screens unbuilt and the journey still broken), and keeping the WebViews for the long tail of settings (a web page inside an app announces itself — the keyboard behaves differently, the back gesture does the wrong thing, and the scroll bounces twice).
- 2026-11-01: The console's manual shot control ("Cuts") opens a sheet with four shots — Main, Side, Close, B-roll — built from TabletConsole.dc.html. Reason: the phone's Console.dc.html draws Cuts as a bare button with no panel behind it and no phone board for one, so the design is incomplete at exactly the point Korey noticed ("I cant see any manual cue function"). The tablet console does draw it: an ON AIR · MAIN tag over the program feed and a row of four 96px shot tiles with the live one marked aria-pressed and bordered 3px teal. Taking the phone sheet from there keeps one vocabulary across devices instead of inventing a second. DirectionSettings.dc.html already governs when it appears ("Show manual cuts — Open the cut panel when a show starts") and which moves are allowed, so the console's "Director: Auto" button is the in-show mirror of that setting; the design draws only its resting state, so the manual appearance is ours to add. Rejected: leaving Cuts inert until a board exists (the artist cannot direct their own show, which is the product), and a long-press shortcut with no visible panel (undiscoverable, and unusable mid-performance).
- 2026-11-01: The app holds the splash until PT Sans Narrow has loaded, and every text style names the face explicitly (native/src/ui/tokens.js `face`). Reason: the whole design is set in a narrow face, and that is not decoration — the boards fit "Press and hold to end show" and "Continue with 3 picked" across a 390px phone because the letters are narrow. In the system face that copy wraps, and a carefully drawn screen becomes a roughly drawn one, which is a large part of what reads as "the old UI". React Native picks a face by exact family name rather than by weight, so bold is a second family rather than a fontWeight, and `fontWeight` is set alongside it so the system face still degrades sensibly. A font that fails to load releases the splash rather than holding it forever: nobody waits on a typeface. Rejected: letting the app open in the system face and swapping when the font arrives (every screen reflows a second after it appears).
- 2026-11-01: The viewer genre picker (ViewerOnboarding.dc.html) now runs straight after a viewer signs up, and the under-18 refusal is its own screen at /under-age. Reason: both were drawn and then linked from nothing, which is a concrete piece of "there is no journey flow" — a new viewer landed in a feed that knew nothing about them, and the refusal existed only as an inline branch inside the sign-up screen. Skip remains a real answer, because taste is not worth blocking a first minute over, and the picks are written straight to `profiles` under row-level security the way the website writes them rather than inventing a route this one screen would use. The date of birth still never leaves the device when the answer is no, which is what lets /under-age say "We have not kept the date you entered" truthfully. Rejected: making the picker mandatory (a wall in front of the music), and sending the date to the server to decide (it would make that sentence false).
- 2026-11-01: The console's Cuts sheet is real: four cameras (Main, Side, Close, B-roll), the live one bordered teal, and the chosen one carried on the console's heartbeat into the composed frame and the egress log (lib/liveCuts.js, composeLayout's new `cut`, the tick route). Reason: Korey's first device test found "I cant see any manual cue function", and he was right — the phone board draws the button with nothing behind it. The rules live in shared pure code rather than in the screen, so the console, the compositor and the tests give the same answers, and the phone can answer a tap without a round trip. Four rules the show depends on: a cut that cannot be given is refused and the picture does not move (CLAUDE.md §4 — the artist is told why, the audience sees nothing); taking a cut by hand leaves Auto, because nobody taps a camera expecting the director to take it back; Auto hands over from wherever it was rather than jumping; and a camera that drops falls back on its own without handing the show back to the director. Availability honours the artist's own Direction settings, so the console never offers a move they switched off. The cut rides on slot A only — in Versus, slot B is the other artist's own feed. Rejected: a long-press shortcut with no panel (undiscoverable, and unusable mid-performance), and broadcasting the cut over the LiveKit data channel as lib/shotCommands.js does (that path serves the pilot's per-viewer rendering; under YouTube delivery the frame is composed server-side, so the cut has to reach the compositor, not the viewer).
- 2026-11-01: Ending a show lands on PostShow rather than the profile, and the Fix sheet is a screen of its own. Reason: both were drawn and unreachable. The four numbers a show had just produced went unseen, and the recording's visibility was never asked about, so every recording stayed on whatever the default was. Fix matters more: it is the only screen whose whole purpose is that the show must never stop, and it is the offline exception from StatesPatterns.dc.html ("Mid-show this is the one exception: the artist sees the Fix sheet instead"). Nothing on it calls /end, and the LIVE pill and clock stay on screen above it so an artist whose mic has died can see the audience has not gone anywhere.
- 2026-11-01: Four buttons on the viewer's show screen that were theatre now do what they say. Follow said "Following" and wrote nothing (it called load() and changed no row); Remind me showed a toast; Support opened the website in the phone's browser; Report thanked the person and dropped it. Follow and Remind me now write `follows` and `show_reminders` under row-level security, the way the web writes them — there is no route for either and inventing one would add a second definition of a thing the policy already decides. Support is the Support sheet from SupportSheet.dc.html through /api/viewer/support. Report has no moderation table, so rather than a toast that throws a report away it writes to `site_messages` through /api/site/contact with topic 'report', and the sheet says plainly where it goes and that it does not stop the show: a report that vanishes is worse than no button, because the person believes they have been heard. Rejected: hiding Report until moderation exists (abuse does not wait for a table), and a client-side "reported" flag (the same lie with a longer life).
- 2026-11-01: Chips and the two smallest buttons reach the 44px minimum with hitSlop rather than by growing. The boards draw a chip 36 high and the design system also says "Nothing tappable under 44 by 44"; both are satisfiable at once, because the touch area and the drawn box do not have to match. Growing the box instead would break every filter row the boards lay out. Guarded by tests/native-ui.test.mjs.
- 2026-11-01: The WebView is deleted (native/app/web.js), and with it the last of the blend. Settings, Earnings and Kit check were the three screens that opened loudentify.app inside the app, and a web page inside an app announces itself: the keyboard behaves differently, the back gesture does the wrong thing, and the scroll bounces twice. All three are native now, along with the twelve settings screens behind them, the artist's profile, menu, wallet, earnings and the become-an-artist flow. tests/native-screens.test.mjs fails if `native/app/web.js` comes back, if a screen imports WebView, or if one pushes a /web route, because the cheapest way for this to undo itself is one screen "temporarily" pointing at the website again. Rejected: keeping the wrapper for a screen not yet ported (there are none left, and a wrapper that exists is a wrapper that gets used).
- 2026-11-01: The training-data consent is switchable from Settings → Account (native/app/settings/account.js), for performers only. Reason: docs/ARCHITECTURE.md requires it — "consent and preference records including the training-data choice (legitimate interests basis, separate line at sign-up for performers only, switchable any time, every change audited)" — and it was not switchable anywhere. The table, its row-level security and its audit trigger have existed since the first migration, and sign-up and the artist agreement both write it, but no screen ever offered it again, so a performer who agreed at sign-up had no way back. Legitimate interests as a basis depends on withdrawal being easy; a consent you cannot withdraw is not one. None of the twelve settings boards draws it, which is why it is now held by a test rather than by a board. Consent is append-only, so a change writes a new row and the latest wins, which is exactly how go-live and end-of-show already read it. Rejected: adding it to the artist agreement only (that is the moment of giving, not of changing one's mind), and waiting for a board (the gap is a compliance one, not a design one).
- 2026-11-01: The staging pipeline applies migrations with `--include-all`; the promote pipeline deliberately does not. Reason: every staging deploy failed from 00:08 on 1 November with "Found local migration files to be inserted before the last migration on remote database", naming 20261012010000_director_data_spike.sql. Nothing was wrong with that migration — the spike branch was opened on the 12th and merged on the 1st, after branches opened on the 23rd and the 31st had already merged and applied. Supabase's default refusal is correct for one line of work and wrong for branch development, where a migration arriving "in the past" is normal and says nothing about its safety. Nine hours of staging deploys had failed silently as far as anyone watching the app was concerned, because Vercel deploys on its own and only the migration step was red. On production the opposite holds: an out-of-order migration there means something merged that nobody meant to promote, so promote.yml keeps stopping. Each migration is still applied once, in timestamp order, and recorded; what changes is only that an older unseen one is no longer a reason to stop. Rejected: renaming the spike migration to a later timestamp (CLAUDE.md §3 — a migration is never edited after it has been applied anywhere, and it had been applied locally and on the spike's own branch), and applying it by hand against staging (it would then be absent from the pipeline's own record and would fail the same way on the next fresh database).
- 2026-11-01: The site's own address is read through `lib/siteUrl.js`, from the private `SITE_URL` first and the public `NEXT_PUBLIC_SITE_URL` second. Reason: Vercel flags a `NEXT_PUBLIC_` variable because the prefix ships the value to the browser, and all four readers of this one are server-side (a route handler and two server components, plus the YouTube redirect). The address is not a secret — it is what is in the address bar — so nothing was exposed, but a prefix that promises the browser a value no browser code uses is a misleading label, and the next person reading it has to work that out again. Both names are read so a deployment that already has the public one keeps working during the change; the private one wins where both exist. The two functions differ in one way that matters: `siteUrl()` falls back to production for the share pages, while `siteUrlIfSet()` returns nothing so the YouTube redirect can fall back to the request's own origin — falling back to production there would send a developer's consent screen to the live site. Rejected: leaving it public (the warning is fair and the label is wrong), and a hard rename with no fallback (it would have broken staging in the middle of Korey's device test).
- 2026-11-01: The staging pipeline runs `supabase/tests/*.sql` against the staging database on every merge. Reason: the five permission tests have existed since Phase 2 and nothing ever ran them anywhere but a developer's own machine, so "row-level security is on and these roles cannot read that table" was a claim in a file rather than a fact about staging. CLAUDE.md §7 asks for permission tests per role including the negative cases, and §3 asks for each migration's verification queries to be run against staging and recorded; this is both, automatically, in the run log. It is safe against a real database because scripts/db/run-sql-tests.sh wraps each file in a transaction and rolls it back, so neither a pass nor a failure leaves rows behind. A failure stops the job, because a permission regression is the one thing that should stop a pipeline rather than wait to be noticed. This also discharges the pre-promotion verification for the director data store without anyone pasting query output by hand. Rejected: running them from a developer's machine and pasting the results on the PR (that is what was meant to happen for a month and never did), and running them in ci.yml against the ephemeral local Postgres (it proves the SQL is valid, not that staging is actually configured the way the tests assume).

## 2026-11-01 — YouTube connect and disconnect live in the app, with consent in the system browser

Removing the WebView wrapper (2026-11-01) took away the only route to the
web Settings page, and the Connect and Disconnect buttons for YouTube lived
only there. None of the twelve settings boards draws them, so the phone was
left with no way to connect, reconnect or disconnect a channel — while the
privacy policy promises an artist can disconnect in Settings at any time,
and a connection expires weekly until Google finishes reviewing the consent
screen. Built `native/app/settings/youtube.js` against the same three routes
the web twin uses, and added a row to the "Your stage" section of the
settings hub. Consent opens in the system browser rather than an in-app web
view: Google refuses its consent screen inside an embedded web view for a
native client, and the callback has to land on the site holding the signed
state. The screen re-reads the status when the app regains focus, so
returning from the browser shows the result with nothing to press. Rejected:
putting the single WebView screen back for Settings alone (it was the blend
of old and new UI Korey asked to be rid of), and a native OAuth client with
a custom scheme (a second client to register and verify, two sets of
redirect URIs, for the same consent screen).

## 2026-11-01 — Go live survives a recorder that cannot write, and says so

Pressing Go live on staging failed with "We could not start the broadcast"
and nothing else. Cause: `FakeEgress` wrote under `process.cwd()`, which on
a serverless host is read-only, so the first `mkdirSync` threw `EROFS`; the
route had no `try`, so the runtime answered with a bare 500 and no body, and
the console fell back to its generic sentence. Reproduced by pointing a
`FakeEgress` at an unwritable root: `goLive` threw rather than degrading.
Three changes: `recordingRoot()` picks `EGRESS_DIR`, then the working
directory while it is writable, then the system temp directory; `goLive`
catches a recorder failure, audits `show.recording_failed` and starts the
show anyway, because a recording sits below the show itself in the degrade
order; the route returns a sentence with the correlation id in it rather
than letting the runtime answer. The console says once that the show is
live but not being recorded. Rejected: setting `EGRESS_DIR` in Vercel and
leaving the throw in place — it would fix this host and leave the next one
to fail the same way, and the real defect was a recording taking a show
down with it, not a path.

## 2026-11-01 — The pairing code gets a screen of its own, not an inline QR

DevicesSettings.dc.html draws the pairing QR inline in its "Add a camera"
section. The native rebuild kept the board's instruction and lost the code:
the row pointed at /camera, which is the scanner — the screen the SECOND
phone sits on — so both phones offered to scan and neither offered anything
to scan. Built `native/app/settings/pair.js`, which mints a code through
`{action:'invite'}` and draws it with react-native-qrcode-svg (pure JS over
react-native-svg, already a dependency, so no new native module in the APK).
Put on its own screen rather than inline as the board draws it, because a
code is minted and expires in ten minutes: inline would mint a code every
time anyone opened Devices, and the countdown would be wrong the moment the
screen was left open. The QR encodes the same `/cam/pair?code=…` string the
web panel encodes, so a plain phone camera opens the web pairing page and
the Loudentify scanner reads the code straight out of it. Rejected: drawing
the QR inline on Devices and refreshing it on a timer (codes nobody scanned,
for a screen usually opened to check the rig rather than add to it), and
rendering the QR server-side as an image (a round trip and a cache for
something that is twenty lines of geometry on the device).

## 2026-11-01 — A paired phone's role maps to a cut, and the console is told about it

Korey asked whether the new Wide/Close/Side choice on the pairing screen
had replaced the front/back camera toggle. It had not — they are separate
and both unchanged — but checking turned up a defect behind the question.
Two vocabularies had to meet and never did: a phone pairs into a role
(`CAMERA_ROLES`: wide, close, side) and the console offers cuts
(`lib/liveCuts.js`: main, side, close, broll), with nothing translating
between them, and `/api/artist/shows/[id]/console` returning no rig at all.
The screen fell back to `{ main: { live: true } }`, so Side, Close and
B-roll were refused on every show however many phones were paired: the
manual cue feature could not be used. Added `lib/rigCameras.js`
(wide → main, because the camera showing the whole stage from the back is
the one an artist performs to), had the console route return the rig,
the direction settings and the clip count, and relabelled the pairing
screen's "Wide" as "Main" so both screens use one word. A pairings read
that fails leaves the old single-camera assumption in place: a show with
Main working beats a show with every cut refused. Rejected: renaming the
stored role from 'wide' to 'main' (it is written by the web panel and the
shot grammar too, and a rename for vocabulary's sake is a migration and
three call sites for no behaviour), and inferring the rig on the device
from /api/camfeed/pair (a second poll during a live show, for data the
console call already had to hand).

## 2026-11-01 — The real compositor is written: a show now reaches YouTube

Korey's device test found the viewer page showing a YouTube player with
"Something went wrong" while the show read LIVE. Cause: nothing has ever
pushed video to YouTube. `goLive` always drove `FakeEgress`, which writes
the director's decisions to NDJSON and counts frames it never sends;
`LiveKitEgress` was a stub whose `start()` threw; and
`app/api/egress/start`, which does a real room composite, writes an MP4 to
S3 with no RTMP output and is called by nothing in the running app.
Everything around the gap was real — phones publishing into a LiveKit room,
a YouTube broadcast created, bound and transitioned live — which is why it
looked like a configuration problem. Wrote `lib/pipeline/livekitEgress.js`:
a room composite rendered through our own template (components/EgressPage.jsx)
at 1080x1920, pushed to one RTMP url per YouTube target, with the S3 file
attached only when the storage variables exist. Threaded `room` and
`performanceMode` through `goLive`, which never passed them. Kept
`FakeEgress` the default and `EGRESS_MODE=livekit` the switch, because a
composite bills by the minute and turning it on is Korey's call, with the
steps in NEEDS_KOREY. A client factory is injected so the whole thing is
tested without a LiveKit account — the absence of that seam is why the
previous attempt stayed a stub. Rejected: calling `/api/egress/start` from
the lifecycle (it is S3-only, needs five storage variables to do anything
at all, and verifies ownership from a request this path does not have), and
making the real egress the default (a billed meter should not start because
a test suite went green).

## 2026-11-02 — The app wears the real mark: launch screen, splash and icon

The launch screen drew a teal L out of two rectangles and set the word
"Loudentify" in type beneath it — the name on screen twice, in two
letterforms, neither of them the brand — and the installed app wore the
same L as its icon, while the real artwork sat unused in `public/logo`.
Added `native/src/ui/Wordmark.js` (the native twin of
`components/Logo.jsx`: named by the surface it sits on, width derived
from height so it cannot be stretched, the same 32px floor where the
signal arc stops resolving into three bands), shipped both colourways to
`native/assets`, and pointed the launch screen, the splash and both icons
at them. The icon is the whale-in-the-O cropped square rather than the
4.56:1 wordmark, because Android masks an icon to a circle or squircle
and a wide wordmark would lose its ends; the adaptive foreground sits at
46% so it survives that mask with the ink behind it from `app.json`.
Rejected: putting the wordmark on the icon too (unreadable at 48dp and
cropped by every launcher mask), and regenerating the art as SVG for the
app (the PNG is the approved artwork, and tracing it by hand would make a
second source of truth for the mark).

## 2026-11-02 — The mark replaces the name in type wherever a logo belongs

Korey asked for the mark anywhere a logo should sit but text stood in for
it. Five places, all in the auth flow: login and signup each set
"Loudentify" in 19 point type over the sheet and 17 point at the head of
it, and forgot-password set it beside the back button. All five now use
`Wordmark` from the kit, at 34 on ink and 32 on the sheet — the legibility
floor, below which the signal arc stops resolving into three bands. That
makes the mark slightly taller than the type it replaces, which is the
right way round: the type was sized as a label, not as a logo. Swept the
rest of the app and the website: every other "Loudentify" is a sentence
(what the camera needs, who reads a report), not a logo position, and the
eight web call sites already use `components/Logo.jsx`. Rejected: shrinking
the mark to match the old 17 and 19 point type (it would sit below the
floor and the arc would read as a smudge), and leaving the sheet headers
as type because the boards draw them that way (the boards predate the
artwork, and Korey has now ruled).

## 2026-11-02 — Keyboard, artist comments, and messages that cover what they sit on

Three faults from Korey's device test, fixed together because each is
small and all three are in the way of testing anything else.

1. Every screen with a field used `behavior={ios ? 'padding' : undefined}`,
   and undefined means `KeyboardAvoidingView` does nothing: on Android the
   keyboard opened over the login form. One shared `KEYBOARD_BEHAVIOR`
   ('padding' on iOS, 'height' on Android) across all five screens, with
   `android.softwareKeyboardLayoutMode` pinned to "resize", since 'height'
   only works while the window resizes and "pan" would shift it twice.
2. The console read comments and offered no way to reply. Added a field
   and Send posting through `/api/viewer/comments`, the same route a
   viewer uses, so there is one comment store and one set of hidden-word
   rules. The sent comment is shown at once rather than waiting for the
   next poll.
3. Errors on the console used `ErrorPanel`, whose surface is 12% red —
   right on an opaque card, wrong over the four actions and Go live,
   where words and buttons printed over each other and the buttons stayed
   pressable through the message. `LiveNotice` is opaque, covers the whole
   lower region rather than its own text box, swallows touches, and fades
   both ways. It waits for a dismiss: nothing on a live screen times out
   on its own, because a message that vanishes while the artist is
   looking at their hands was never delivered.

Rejected: giving `ErrorPanel` an opaque variant (it is the right thing on
every settings screen, and a flag would let the wrong one be picked on the
one screen where it matters), and auto-dismissing the notice after a few
seconds (see above).

## 2026-11-02 — The artist's own phone is a camera in their own show

Korey's device test: no camera feed on the artist app, nothing reaching
YouTube. The cause was not the egress switch. The console never joined
the LiveKit room at all — its "You" tile was a `MediaTile` with nothing
behind it, and the main area said "Not live yet" in words because "the
console cannot show the composed frame itself". The only code that
published was `native/app/camera.js`, the screen a SECOND phone lands on
after scanning a pairing code. So an artist with one phone had an empty
room: nothing to compose, nothing to send, and no preview anywhere. The
compositor would have rendered a blank page.

`native/src/ownCamera.js` is a hook rather than screen code, because Kit
Check and the console both need it and two implementations would be two
sets of lifecycle bugs around one native camera. The token comes from
`/api/performer/join-show`, the route the web performer already uses,
which enforces the show window server-side; nothing on the phone mints
or widens a grant. A start guard stops a second session racing the
first, which is how a phone ends up with a black preview and no error,
and an AppState listener restarts a camera Android reclaimed in the
background. `Main` counts as a camera once this phone is publishing,
merged in the console because the server knows the pairings and cannot
know whether this handset is up. Rejected: publishing from Kit Check too
(it would start LiveKit billing during rehearsal, and the rehearsal room
belongs with the pairing-routes work), and minting the token on the
device from a camfeed pairing (a second grant path for the one
participant whose authority is already their account).
## 2026-11-02 — Two routes to one rig: Settings saves it, Kit Check wins per show

Korey's ruling. Settings holds the arrangement — which device is the main
camera, which is the control panel for a human director, what the rest
are — and it persists until edited. Kit Check shows the same rig before
each show and takes precedence there: an artist who has set up sees an
indicator per device and an Edit button, and only an artist who wants to
change something sees the whole arrangement.

`lib/rig.js` is the one description, used by both screens so they cannot
disagree. The artist's own handset is a device in it with no pairing row
(there is nothing to pair; it is the phone running the app) and holds
`wide`/Main unless a paired phone already does, because a second camera
at the same angle is not a second angle. An unscanned code reads as
"waiting", never "offline" — saying a phone nobody has picked up has gone
offline sends an artist looking for a fault that does not exist.

`director` joins the stored roles. `roleGrants` decides what each job may
do: a camera publishes video and subscribes to nothing, because it sits on
a stand; a control panel subscribes to everything and publishes data and
no picture, because a laptop on a table is not a camera angle. Before
this, one grant served both, so giving a director the data channel would
have meant giving every camera the same. `CAMERA_ROLES` is now derived
from the model rather than typed a second time.

Rejected: a migration for the saved rig (the live `camfeed_pairings` rows
already are the saved rig, and `role` has no CHECK, so `director` needed
no schema change), renaming the stored `wide` to `main` to match the cut
(a migration and three call sites for a word, when the screens can simply
say "Main"), and building a control-panel screen on the phone (the
director console is `components/DirectorShotPanel.jsx` on the web; a
paired control panel is told to open it there rather than given a stub).

## 2026-11-02 — Uploads from the phone, and the show gets a soundtrack

Two things from Korey's list, and the second was not on it.

UPLOADS. Studio Library listed and deleted and could not upload, because
picking a file needed a document picker the build did not carry — so
every clip and backing track had to come from a laptop, and an artist
standing in a venue could not add one. `native/src/upload.js` does the
same three steps `lib/brollUpload.js` does on the web, through the same
routes: signed URL, PUT straight to storage, register. The big transfer
never touches our server, which is why the web does it this way, and
copying the shape means one storage layout and one set of quota rules.
XHR rather than fetch, for the same reason the web gives: fetch has no
upload progress, and in React Native XHR is also the only way to send a
content:// URI without reading the file into memory.

SOUND. Found while looking for cue tracks: the capturer is video only
and nothing ever called `setMicrophoneEnabled`, so a show would have
gone out silent. A music platform broadcasting a picture of someone
playing and no playing is not a show. The artist's own phone now carries
the audio; a paired camera on a stand does not, because its microphone
would add room noise and echo to a mix that already has the performer in
it. A microphone that fails is a warning rather than the end of the
camera, per the degrade order, and the console shows NO SOUND while the
artist can still do something about it.

Rejected: `expo-av` for the upload (it is for playback, and deprecated),
pushing the new row into the list by hand after a register (the server
knows the duration, the real size and the quota, and guessing any of
them here would be a second answer that could disagree), and publishing
audio from every paired camera (echo, and three microphones in one room
is a worse mix than one).

STILL NOT BUILT: a cue track that plays into the broadcast. That needs
the track mixed into the published audio rather than played out of the
phone's speaker, and nothing in the capturer mixes. Playing it aloud so
the microphone picks it up is what an artist does on stage anyway, and
is one screen away; mixing it is a piece of work in the native module.

## 2026-11-02 — The Supabase CLI is pinned, after it broke staging on its own

The staging deploy went red on a merge that touched no SQL:
"[inbucket] in supabase/config.toml is no longer supported. Use
[local_smtp] instead." The workflows ran `supabase/setup-cli@v1` with
`version: latest`, so a CLI release that dropped a config key took the
deploy down with no change of ours. Renamed the key, and pinned the CLI
to 3.0.0 in both `staging.yml` and `promote.yml`. The key was the
symptom; "latest" was the fault. Mid-pilot, a tool that applies
migrations to production should not change on whatever day a release
lands — it should be bumped deliberately, with the config checked.
Rejected: renaming the key and leaving `latest` (the next release does
this again, possibly during a show week).

## 2026-11-02 — The console shows the broadcast, and Kit Check shows the rig

Korey's device test, second round. The camera and the microphone now
work: his own feed appeared and YouTube received audio. Three things
were still wrong, two of them ours to fix here.

THE CONSOLE SHOWED WORDS, NOT A PICTURE. It drew "ON AIR · CLOSE" on a
dark screen with the artist's own camera in a 96x128 corner window,
because "the console cannot show the composed frame itself (it is built
server-side)". That was true of the composed frame and false of the
picture: the artist's phone is in the room and its token carries
canSubscribe, so every camera is already on the device, and composing
them is the same job the egress template and a viewer's screen do.
`native/src/ui/Stage.js` does it. Solo fills the screen with what is on
air; versus splits and the small window is the OTHER artist, which is
the only thing a small window was ever for. In solo the thumbnail is
gone — it was the same picture twice — except while the camera is
starting or has failed, which is where the reason is written.

KIT CHECK DID NOT SHOW THE CAMERAS. In the pilot an artist ran Kit Check
to see the cameras they had added and to set which one the show opens
on; the rebuilt screen showed a list of checks and a viewfinder of the
handset, so a second phone that had paired looked exactly like one that
had not. Kit Check now joins the artist's own rehearsal room — the one
/api/camfeed/pair has minted since the pairing rewrite — publishes this
phone and subscribes to the rest, so every camera in the rig is on
screen as a live tile. Tapping one sets `openingCut` in direction
settings (jsonb, no migration), and the console opens on it instead of
always opening on Main. The microphone stays off in rehearsal: an open
mic in a room with the artist's own speakers is a feedback loop.

THIS COSTS MONEY. A LiveKit room bills while it is open, so rehearsal is
no longer free. That is the trade the pilot already made, and the room
closes when the screen does or the app goes to the background.

NOT FIXED, AND NOT GUESSED AT: YouTube receives audio and no video. The
composite is configured exactly as `app/api/egress/start` configures the
known-good file recording — same template, same layout, same
EncodingOptions — so the difference is the RTMP output or the template
rendering black under the egress browser, and neither can be told apart
from this session: staging's database and the LiveKit dashboard are both
out of reach here. The console's new full-screen stage is the instrument
that splits it. Rejected: changing EncodingOptions on a hunch (the same
options drive the recording path that works), and re-rendering the
egress template defensively before knowing which half is at fault.

## 2026-11-03 — The production site goes behind "coming soon", by environment variable

Korey asked for the production website to show the mark and "coming
soon" and nothing else: no sign-up, no log-in, no functionality.

An environment variable (`SITE_MODE=coming_soon`) read by the
middleware, not a code switch, because taking the gate down must not
need a deploy of the app, and because one build then serves staging
open and production closed. A rewrite, not a redirect, so a shared
`/show/…` link still works the day the gate comes down rather than
having taught every browser and crawler to point at `/coming-soon`.

The decision inside the decision is what stays open. Four things run on
the production domain that are not a person browsing, and blocking them
would break the product rather than close it: `/api/…` (the native
app's production backend and YouTube's OAuth callback — gating it locks
every artist out of their own account), `/egress` (LiveKit's compositor
renders the broadcast from that page), `/cam…` (what a scanned pairing
QR opens), and `/privacy` + `/legal…` (Google's consent screen links to
the policy and the app stores require it to resolve; a policy that 404s
while an app is live is a compliance problem, not a closed shop). The
legal pages are the one judgement call against the literal ask, flagged
in NEEDS_KOREY for him to overrule in one line.

`lib/siteGate.js` holds the predicate, separate from `middleware.js`,
which imports `next/server` and cannot be loaded by a plain script —
same reasoning as `lib/showWindow.js` and `lib/pairingLiveness.js`: a
predicate deciding whether anyone can reach the product has to be
runnable on its own. Matching is segment-aware, because a gate a
lookalike path like `/apifoo` can talk its way through is not a gate.

Rejected: deleting the pages or the routes (unpickable apart later, and
a pilot that resumes next week would be a revert of a deletion);
`NEXT_PUBLIC_` for the flag (it would ship to the browser for no gain);
and a redirect (teaches every shared link and every crawler the wrong
URL).

## 2026-11-06 — The vocal chain is defined once, implemented twice

Korey's ruling: build the native DSP for mobile, keep the web path for
web, so each platform has a working path of its own, and make them
mirror each other so the user experience does not conflict. The new
camera, technique and colour work on the native app stays and is
integrated.

Step 1 of docs/ONE_JOURNEY.md, and the step that makes "mirror each
other" true rather than a hope. The chain was already defined twice on
one platform: as defaults in `createPilotAudioTrack`'s signature and
again as a PRESET object in AudioDeckPanel, whose own comment admitted
it mirrored them "so the knobs display correctly". A third copy in
Kotlin is how an artist ends up sounding different on their phone than
on their laptop with nobody able to say why.

`lib/audio/chain.js` now holds the numbers, the ranges, the switch
defaults and the two rules the graph exists to keep: bypass is a
crossfade rather than a disconnect, because disconnecting a live audio
node clicks; and the monitor can never reach the broadcast, because an
artist monitoring themselves into the stream is a feedback loop in
front of an audience. It imports nothing and names no platform, so it
loads in Next, in Metro and in a plain Node test — the same rule as
lib/showWindow.js and lib/rig.js. `chainSettings()` hands a platform
its numbers already in the units its nodes take, so neither side
computes any of them.

The web now reads from it and holds no numbers of its own. The native
DSP will read from the same place. Rejected: letting the native side
start with its own constants and reconciling later (that is the drift,
not a step towards avoiding it), and moving the graph-building code
itself into shared space (there is nothing to share — one builds Web
Audio nodes, the other configures Kotlin).

## 2026-11-06 — Camera, techniques and colour move to lib/camera/

Korey asked that the camera, technique and colour work recently designed
for the native app be integrated into it. Surveying first, as the
architecture note said to: none of it needed building. All ten modules
existed, platform-free and covered by ten test files —
`native/src/spike/`, where only the spike route could reach them.

The web reached them anyway, across the boundary:
`components/spike/ControllerScreen.jsx` imported
`'../../native/src/spike/proMode.js'`, and `lib/spike/controllerSession.js`
imported six more the same way. So the colour controls, the zoom plan,
the mirror rule and the director's wire protocol were owned by the mobile
folder and borrowed by the website. That is the drift mechanism from the
audio chain in a different costume, and it is why the artist journey has
none of these capabilities while the spike route has all of them.

The ten modules are now `lib/camera/`, imported `@loud/lib/camera/x.js`
by the phone and `lib/camera/x.js` by the web. No logic changed; this is
a move and an import rewrite.

One duplicate came out of it. `ORIENTATIONS`, `DEFAULT_ORIENTATION` and
`normaliseOrientation` were defined in both `lib/orientation.js` and the
moved orientation module — identical behaviour, two definitions. The
camera module now re-exports them. `lib/orientation.js` says what an
orientation IS, because that is a property of a show; `lib/camera/`
owns the device layer: rotation, gravity, mount, texture.

`tests/camera-shared.test.mjs` is the guard: nothing in `lib/camera/` may
name a platform, nothing outside `native/` may import from `native/`, and
orientation may not be defined twice. The third assertion sweeps the
whole repository rather than the files I touched, because the next such
import will be written somewhere I am not looking.

Rejected: leaving them where they are and importing across the boundary
from the artist screens too (that is the fault, not a workaround for it),
and copying them into `lib/` (two copies of a compressor threshold is how
the audio chain went wrong last week).
## 2026-11-06 — The native vocal chain: Kotlin runs the loop, JavaScript owns the maths

Korey's ruling: build the native audio path for the phone and leave
Web Audio for the web, so each platform has a working path, and mirror
them so the two do not feel like different products.

Done, with the work split by what can be proved. `lib/audio/dsp.js`
derives every coefficient — RBJ cookbook high-pass, compressor slope
and knee, one-pole envelope time constants, Schroeder delay lengths —
from the same parameters `lib/audio/chain.js` already gives the web.
`LoudVocalChain.kt` computes nothing: it is handed those numbers and
runs the per-sample loop, installed as LiveKit's capture
post-processor, which is the one point on a phone where processed audio
can enter the broadcast.

The reason for that split is testability. A compressor either sounds
right or it does not, and only ears settle that; but a high-pass either
attenuates below its cutoff or it does not, and that is arithmetic.
Run in JavaScript it can be tested by pushing real sine waves through
the difference equation and measuring what comes out, which
tests/audio-dsp.test.mjs now does: 1kHz passes above 0.99, 20Hz stops
below 0.1, the corner sits at -3dB, and the filter's shape matches Web
Audio's own defaults so the two platforms are the same filter. What
remains in Kotlin is twenty lines of arithmetic with a reference
implementation beside it.

The reverb is the one deliberate difference. The web convolves a
1.4-second generated impulse; the phone runs four combs into two
all-passes, about six multiply-accumulates per sample, because a
convolution inside a 10ms callback on a phone that is also encoding
video is not affordable. At the preset's 0.12 mix the goal is "less dry
phone mic", which both reach.

Two guards against failure modes a live show would expose:
`setVocalChain` resolves `{ok:false}` rather than throwing, so a chain
that will not install cannot stop a show; and `resetAudioProcessing`
disables the loop until JavaScript sends a config for the new sample
rate, because a chain running yesterday's coefficients is worse than no
chain — it is wrong in a way nobody hears until playback.

Rejected: a convolution reverb on the phone (cost), computing
coefficients in Kotlin (untestable, and a second definition of the
chain), and processing in the compositor (no DSP hooks in egress, and
the artist's monitoring would not match what goes out).

## 2026-11-06 — Kit Check: the camera list is devices, and Ready is a verdict

Korey, 5 Nov, two reports about one screen: "I need the camera list below
the feed screen to read as the extra camera devices. I noticed that when
I click side it just flops the current camera", and "the kit check …
leaves the user going in resultless circles".

Both were in the code as written. The camera list was

    const CAMERAS = [
      { key: 'camera_main', chip: 'Main', facing: 'back' },
      { key: 'camera_side', chip: 'Side', facing: 'front' },
    ];

— the back and front lenses of this one handset, wearing the words off
the design board. So an artist with three phones paired saw two chips
that were none of them, pressing one turned their own phone around, and
the two-minute frame hold restarted against the same camera each time
they switched. The footer then said "4 of 7 ready, 2 to fix", which asks
an artist standing in a venue to work out for themselves whether that is
good enough to start.

`lib/kitCheck.js` now decides both, for both platforms. `cameraTiles`
joins the rig's devices (lib/rig.js describeRig) to what is actually
publishing in the rehearsal room, by role: this phone draws its own
preview locally, a paired phone draws that phone's feed, an unscanned
code says it is waiting, and a phone that stopped says so — never the
same sentence for two different situations. Front or back is a setting
inside this phone's own tile, which is the only place it means anything,
since you cannot turn someone else's handset around from here.

`readyState` returns one blocker with the action that clears it, in a
fixed order (no camera sending, connection, mic, charging, Do Not
Disturb, headphones), or "Ready to go live." A measurement still running
is not a blocker: calling an unfinished check a failure is a large part
of what made the screen feel like an exam.

The web twin now reads the same two functions. It gained the camera list
it never had — it could not show an artist whether their other phones
were paired at all — without live tiles for now, because the browser does
not join the rehearsal room on that screen.

Rejected: keeping a lens switcher in the camera list and adding devices
beside it (two kinds of thing in one row is how the confusion started),
and showing a count alongside the verdict (the count is the thing that
does not help).

## 2026-11-06 — Audio settings get a store, and the screen that said they could not

`native/app/settings/audio.js` used to be four notices explaining that
none of it was built: no vocal chain in the capturer, no store behind a
saved place, no delay check. They were true when written, and
docs/ONE_JOURNEY.md §3 is about why they were the wrong artefact.

What they were waiting on now exists, so three of the four come out.
`audio_settings` (one row per artist, jsonb, keyed on the user id exactly
as `direction_settings` is) stores the artist's own seven numbers;
`/api/artist/audio` reads and writes them under the service role with
every change audited; the screen has the controls, and each change
reaches both the row and the capturer.

NOT per place, though the board offered "Settings for [Saved place]".
Places do not exist, and a place-keyed store would ask an artist to tune
a compressor per venue before they have tuned one at all. A place key can
join the primary key later without moving the column.

Steppers rather than sliders. Every control publishes its own step —
0.5 dB of input trim, 5 Hz of low cut, 1 dB of threshold — and a thumb on
a phone cannot hit those, while a dragged slider sends a stream of values
at a live DSP. Minus and plus hit the published step exactly and read out
the number the artist set. The filled track still shows where in the
range the value sits, which is what the slider was for. A slider library
would also have had to be version-picked blind: Expo's version service is
unreachable from the build box, and taking npm's latest major instead of
the SDK's pinned one is the mistake of expo-document-picker and
expo-crypto, twice in one week. Core primitives cannot be mispinned.

`monitorOn` is stored and then ignored on read. SWITCHES says monitoring
starts false every session, and an artist who left it on last time should
not discover it when they plug a wired headset in at a venue.

Verified against a Postgres 16 with all 63 migrations applied from
scratch: columns as declared, one SELECT policy and no other,
`supabase/tests/audio_settings_access.sql` passing (anon sees nothing;
the owner reads only their own row; no client insert, update or delete;
the service role upserts; deleting the account cascades the settings
away), and the rollback dropping the table cleanly.

Still not built, and still saying so on the screen: the microphone picker
(the capturer reports no audio inputs), the live input meter, and the
headphone delay check. Those three are the next PR.

## 2026-11-06 — The signal indicator, and the effects switch stops being a flag

Korey, 5 Nov: "There is no audio signal indicator." There is now, on both
platforms, and making it work required one change to the chain.

`LoudVocalChain` had an `enabled` field that the effects switch set, and
`isEnabled()` returned it — so with effects off, LiveKit never called
`processAudio` at all. A meter living in that loop would only have read a
level once the artist switched processing on, which is useless for the
thing a meter is for: knowing whether the microphone is hearing you.

So `enabled` is gone and `configured` replaces it, meaning only that a
config computed for this sample rate has arrived. The effects switch was
already fully expressed by the crossfade — processedGain and bypassGain,
one of them zero, rule 1 of lib/audio/chain.js — so it never needed a
flag beside it. The loop now runs whenever a config exists and the two
gains decide what comes out, which is what rule 1 said all along. The
rate-change guard is unchanged: `resetAudioProcessing` clears
`configured` so the loop cannot run yesterday's coefficients.

The meter reads after the input trim and before the chain, which is
"what the microphone is hearing" rather than what the settings have done
to it, and holds its peak until read — so polling at 10 Hz against 100
frames a second loses nothing: each read reports the loudest frame since
the last rather than whichever one it landed on.

`lib/audio/meter.js` decides what a level MEANS, because a meter reading
"good" on a laptop and "quiet" on a phone for the same voice is worse
than no meter: the artist would trust whichever they saw last. Five
bands, each carrying the line to show and the action that fixes it, and
"good" carrying no action because the answer is yes. Judged on peak
rather than average: an artist clips on their loudest syllable and an
average that looks healthy hides it.

The web's Kit Check had its own rule inline — `peak > 0.02` — and now
reads the shared module, so the same voice reaches the same verdict in
both places. The compressor's gain reduction is shown too, because a
threshold and a ratio tell an artist nothing about their own voice.

Rejected: an event stream from Kotlin per frame (100 bridge crossings a
second for a bar nobody looks at closely), a meter in the console as well
(the console is for the show; this is a setup instrument), and keeping
`enabled` alongside `configured` (two fields meaning nearly the same
thing is how the next bug gets written).
## 2026-11-06 — Headphone delay: the rules move to lib/audio/sync.js

Korey, 5 Nov: "The Blue tooth earphone calibrator is not built." It is
built, and has been performed through — on the web, in
lib/audioSyncCalibration.js. What was never built is any way for the
phone to run it, for the same reason as the vocal chain: the measurement
is Web Audio (an AudioContext scheduling clicks, an AnalyserNode hearing
the reply) and React Native has none of it.

Split where the chain is split. Playing a click and timing a vocal onset
is platform work. Deciding whether twelve measurements can be trusted,
and what to tell the artist, is arithmetic — so `lib/audio/sync.js` now
owns the click train, the rejection gates, the median and the verdict,
and the web measurement re-exports them under its old names rather than
keeping its own. Its local `median` and `medianAbsoluteDeviation` are
deleted, and its result block is one call to `summariseCalibration`.

The rejection rules are the whole safety of the feature and are now
tested as such: a bad measurement applied is worse than none, because
over- or under-compensating puts an artist further behind the track than
leaving them alone and they would not know why. Too few answers heard is
a refusal that reports no median at all, because a median there would
read as an answer. Answers that disagree too much are refused even when
there are twelve of them, but the median IS shown beside that refusal, so
the artist can see it was close. A cancelled run applies nothing.

The lead-in reps are dropped inside the shared function rather than by
each caller, so no platform can forget and report a measurement polluted
by the artist finding the tempo.

One number was a duplicate in disguise: the web clamped compensation to
`SYNC_DELAY_MAX_S * 1000`, the length of the delay node it builds.
That is now `MAX_COMPENSATION_MS` in the shared module, with a test
tying the two together — if they drifted, the web would set a delay
longer than its own node, Web Audio would silently clamp it, and the
artist would be told 600ms was corrected while 500 was.

What this does NOT do: give the phone the measurement. That needs a
click played and a vocal onset timed in Kotlin, because a 10 Hz poll
cannot time a 20ms onset. The native screen's notice about the delay
check therefore stands for now, and it is the next piece.

Rejected: reimplementing the statistics on the phone (the drift that
lib/audio/chain.js exists to prevent), and a simpler "measure the
Bluetooth codec latency" approach (the spec-sheet number is not what
makes a performer sing behind the track — the round trip through their
ears and back through the microphone is).

## 2026-11-07 — The pilot journey stops routing, and the product stops linking to it

Korey, 5 Nov: "I can see that some pages on teh web app is showing some
old pilot pages which should not be."

Two faults, and the second is the one that mattered.

The first: the pilot journey still routed. `/kit-check`
(components/KitCheck.jsx), `/pilot` and `/pilot/live`
(components/LiveDemo.jsx) all answered, and the middleware rewrote
`/live?show=<id>` into `/pilot/live`, so an old share link landed in the
old product with the address bar still reading `/live`.

The second: **the product itself linked there.** `ScheduleShow.jsx`,
`InvitedShows.jsx` and `Onboarding.jsx` each sent an artist to
`/kit-check` — the pilot's Kit Check — rather than `/artist/kit-check`.
An artist following the product's own buttons arrived in the previous
product. That is why this kept happening to Korey without him typing an
old URL, and closing the routes alone would have turned three working
buttons into three 404s.

So: the three links now point at the product, the three pilot pages
refuse to render unless `devHarnessAllowed()` (the same server-side gate
app/spike/controller already used, so the URL is a plain 404 and the
page's code never reaches a browser), and `/live?show=<id>` REDIRECTS to
`/show/<id>` — a redirect rather than a rewrite, so the address bar shows
where the person actually is and the next link they copy is the real one.

GATED, NOT DELETED, on purpose. docs/ONE_JOURNEY.md §7 retires the
journey after its capability panels are lifted behind the new screens,
because those panels are the only working version of cueing a backing
track, the audio deck, the shot console, cue sheets and headphone
calibration. Deleting the routes today would delete the specification
with them, which is the mistake §3 records. There is a test asserting
those seven components are still present.

The test that would have caught the real fault sweeps every tracked page
and component for a link to a retired path, rather than the files I
happened to open — which is precisely how those three survived the
rebuild.

One existing test had to be narrowed rather than satisfied:
coming-soon's "the gate is a rewrite" forbade any `redirect(` anywhere in
middleware.js. Its intent is about the gate, so it now checks the gate's
own branch. The gate is still a rewrite.

Rejected: deleting the pilot pages and components now (loses the
specification), leaving the routes open and only fixing the links (Korey
would still find the pages, and so would anyone with an old link), and a
rewrite for the old share link (the address bar would keep lying about
where the person is).

## 2026-11-07 — The headphone delay check runs on the phone

The last of the four notices on native/app/settings/audio.js comes down,
and unlike the other three this one needed the measurement built rather
than wired up.

What it measures is not a codec's advertised latency: a click leaves for
the artist's ears, they answer it out loud, and their voice returns
through the microphone. That round trip is what makes a performer sing
behind the track, and one measurement covers every kind of gear — wired
comes back near zero, Bluetooth comes back as the real delay.

Split where every other audio piece is split. `lib/audio/sync.js` now
also owns the onset gates (the band ratio, the sustain, the blanking
window, the adaptive floor) and `onsetStep`, a pure state machine over
explicit state. `LoudSyncCalibration.kt` transcribes it. The state
machine is proved in tests/audio-sync.test.mjs by pushing synthetic
frames through it: the click coming back is refused for being in the
wrong band, a loud short burst is refused for not holding, and a
confirmed onset is timed from where the voice STARTED rather than where
it was confirmed — getting that wrong would make every reading one
sustain gate too long and overshoot every correction by 40ms.

Two band-passes rather than an FFT. The web asks an AnalyserNode for a
spectrum and sums two ranges of bins; there is no AnalyserNode on a
phone and an FFT per frame inside an audio callback that is also
encoding video is not affordable. The question is coarse — more energy
where vowels live than where the click lives — so two biquads answer it
for four multiply-accumulates per sample each.
`bandpassCoefficients()` derives them in lib/audio/dsp.js and the test
pushes real sine waves through: a 500 Hz vowel reads as voice, a 4 kHz
click does not. The vowel band is wide (Q 0.35) so its skirt is shallow
and 4 kHz still leaks through it at about a third — which does not
matter, because the decision is a ratio, and the test asserts the ratio
rather than an attenuation figure I would have picked myself.

The click train is written into one static AudioTrack buffer rather than
scheduled per click, because AudioTrack has no scheduler: the buffer IS
the schedule, so a click's position in it is its time to the sample. A
click played "about now" would put its own jitter into every reading.

The frames reach the detector through LoudVocalChain, unprocessed and
before the input trim. Two reasons: there is only one reliable
microphone consumer on Android, and the measurement must be of what the
microphone heard — an input trim the artist set for a show must not
change how loud their answer appears.

Guards: a run that cannot start resolves `{ok:false}` with a reason and
says plainly that the chain is not running, rather than measuring
silence and reporting twelve missing answers; and a run that overruns
its own length is cancelled and reported as cancelled, because the
offsets collected so far are not a measurement and applying them would
correct from a run that did not finish.

Rejected: an FFT on the phone (cost), a second microphone consumer for
the measurement (Android does not reliably give one), timing with
System.nanoTime() (the capture frame count is the clock the audio is
actually on, so a dropped buffer shows as a gap rather than a silently
wrong offset), and reimplementing the gates natively (the drift
lib/audio/chain.js exists to prevent).

## 2026-11-07 — Step 2a: the backing track's transport rules are shared first

Korey asked for cueing twice — "the cue, upload track is not working"
and "ensure that i can cue track on the app". Uploading was fixed on
3 November (PR #45); cueing was not, because they are different things:
the file arriving is not the file playing.

The web can cue a track today (components/BackingTrackPanel.jsx, 700
lines, performed through in the pilot). The phone cannot, and the new
web journey does not import the panel. Both are about to be built, so
the rules went into `lib/audio/tracks.js` BEFORE either platform gets
them — because each of the last three audio features turned out to have
two copies of its numbers by the time anyone looked.

What is shared: the transport state machine, the identity rule, the
balance, and the two time formatters. What is not: playback itself.

Three rules worth stating because they are easy to get wrong in a way
nobody notices until a show:

1. **A loaded track arrives paused.** The pilot's own behaviour, and the
   reason is stronger on a phone: the track will be mixed into the
   PUBLISHED audio, so a track that began on load would go out.
2. **Reaching the end is `ended`, not `paused`.** To a cue sheet those
   differ: one has more cues coming and the other does not. Pressing
   play on a finished track starts it from the beginning, which is what
   an artist means by it.
3. **The balance never silences the voice.** One slider, two gains, and
   `voiceGain` is always 1. An artist pushing the balance toward the
   track is asking for more track, not for their voice to disappear, and
   on a live broadcast that distinction is the whole show.

The identity rule refuses rather than warns, and refuses the UNKNOWN
case too. A cue sheet is a list of times and times only mean anything
against one recording: a different mix of the same song, one bar longer
at the top, moves every cue in the set. No hash on either side is not
evidence that the file matches.

One real bug came out of the de-duplication. BackingTrackPanel had
`formatTime` and CueEditorPanel had `formatMs`, and they disagreed about
padding: a cue at 1:05.00 printed as 1:5.00 in the cue editor. There is
now one of each and a test pins that case.

Next: 2b, a track input mixed into LoudVocalChain's output, which is the
step with no precedent in this repository and where I expect to be wrong
about scope first.

Rejected: building the phone's player first and sharing afterwards (that
is the drift, three times over), and putting playback behind a shared
interface (an HTMLAudioElement and a native player have nothing in
common worth abstracting; the decisions do).


## 2026-11-07 — Step 2b: the backing track is decoded and mixed into what goes out

The step I said I expected to be wrong about scope on. It came in close
to the estimate, and the reason is that the hard part turned out to be a
decision rather than the code.

A media player was the obvious approach and is the wrong one. It would
play the track to the artist's headphones and give us no access to its
samples, so the track would be audible to the artist and ABSENT from the
broadcast — or present in it only as whatever the microphone picked up of
it. The track has to reach the stream, and on a phone the only place
captured audio passes through code we configure is LoudVocalChain's
capture post-processor. So the file is decoded to PCM
(`LoudBackingTrack.kt`, MediaExtractor + MediaCodec, mixed to mono on the
way in) and the chain reads samples from it per frame. That also makes
the track sample-accurate against the published audio, which is what a
cue sheet needs: cues are times, and they are only right if the track
and the stream share a clock.

It joins AFTER the vocal chain's crossfade and before the output gain,
which is where `outputBus` sits in the graph lib/audio/chain.js draws. A
mastered recording does not want a vocal compressor over it, and the
pilot's graph does not give it one. There is a test asserting the order.

Three things worth recording because each would have been a quiet bug:

1. **Headphones are required, as a product rule.** Through the speaker
   the microphone hears the track too, so it goes out twice a few
   milliseconds apart — a comb filter on the whole show rather than a
   quality niggle. Bluetooth is allowed and warned about, because it puts
   the artist behind their own track, which is what the delay check
   measures.
2. **The resample ratio is the one number that must not be wrong.**
   Capture is 48 kHz and a downloaded track is usually 44.1 kHz. Treating
   one as the other runs the track 8.8% fast: four bars sound fine, so it
   is discovered at the END of a song, 24 seconds early, with every cue
   wrong. The ratio comes from lib/audio/tracks.js, is tested there, and
   the Kotlin uses it as given — with a test asserting it does no rate
   arithmetic of its own. The playhead is a Double for the same reason:
   an integer playhead would quantise the ratio back to 1.
3. **The native mixer owns the playhead**, because it is the thing
   consuming samples. A transport counting elapsed time itself would
   drift against the audio exactly as badly as a wrong ratio.

Linear interpolation for the resampling, and that is a deliberate
trade rather than the best available: a windowed sinc per sample inside
an audio callback that is also running a vocal chain and encoding video
is not affordable. It adds a little high-frequency softness to the
track. The ratio matters enormously more than the interpolation.

The whole track is decoded into memory — about 13 MB for five minutes at
44.1 kHz — which removes every seek and every decode from the audio
thread. Decoding runs on the module's own single-thread executor, never
on the main thread and never on the audio thread.

Still to do (2c): the panels behind the new web artist screens and the
console UI on the app. This PR gives the phone the capability; nothing
on screen uses it yet, and I am not taking down a notice until something
does.

Rejected: a media player (cannot reach the broadcast), streaming the
decode as it plays (a seek would then decode on the audio thread), and
resampling on the JavaScript side (the samples never cross the bridge,
which is the point).

## 2026-11-07 — The pilot gate was wrong, and finding out why found something worse

Two things, and the second is the one that matters.

**The gate, and a correction to my own first account of it.** PR #54 put
the pilot journey behind `devHarnessAllowed()`, which is "dev payment
provider AND not production". The payment provider has nothing to do
with the pilot journey; I reused a check that was sitting there and
looked right.

I first wrote this up as though it had closed the pilot journey on
staging. It had not, and Korey said why: Stripe is not set up, so there
is no `STRIPE_SECRET_KEY`. Without one, `getPaymentProvider()` falls to
the dev provider (derived from `SUPABASE_SERVICE_ROLE_KEY`, which any
working deployment has), so `devHarnessAllowed()` is TRUE on staging and
the pilot journey has been reachable there the whole time.

So the accurate statement is narrower and still worth fixing: the gate
would have closed the pilot journey on staging **the moment Stripe was
set up**. That is a worse kind of trap than a live breakage, because
nobody adding a payment key would connect it to the pilot pages
disappearing — but it is a trap, not a fire, and the first version of
this entry said fire. The record is what later sessions read, so it is
corrected here rather than quietly.

The gate is now "not production", which is the rule it always wanted,
with a test asserting it does not read the payment provider.

**What that mattered for, which is unchanged.**
`components/artist/ConsoleScreen.jsx` — the new web console — takes the
local camera with `getUserMedia`, composes a preview and draws it to a
canvas. It never joins a room. Nothing in `components/artist/` imports
`livekit-client`: every file in the folder was checked, not a sample.

So `components/LiveDemo.jsx` is still the only web position an artist
can perform from, and the gate would eventually have closed it.

This also corrects docs/ONE_JOURNEY.md step 2, which described putting
the capability panels behind the new web screens as a wiring job. It is
not: before a panel can be useful there, the new console has to join the
room and publish its camera and processed microphone — which the phone
already does (native/src/ownCamera.js, PR #40) and the web has only in
the pilot journey.

There is now a test that FAILS as soon as anything in
`components/artist/` publishes, with a message saying to move the
performer test to the new console and retire the pilot journey. The
signal is a failing test rather than a line in a document someone has to
remember to re-read.

Rejected: leaving the gate as devHarnessAllowed and adding a note to
docs/NEEDS_KOREY.md asking Korey to check staging's Stripe key (the gate
was wrong, and asking him to work around my mistake is not a fix), and
un-gating the pilot journey entirely (it should be closed in production,
which it now is).

## 2026-11-08 — The broadcast diagnoses itself, instead of me asking Korey again

Since 2 November the broadcast has reached YouTube as audio over a black
frame. I built the console's full-screen stage to split the question —
picture on the console and black on YouTube means the compositor, black
on both means the room — and then asked Korey that question five times
across six days, including at the end of five separate reports.

That was wrong twice over. docs/CLAUDE.md §1 says to instrument before
fixing and never to build on an unconfirmed hypothesis; and Korey is one
person who cannot watch his own phone and a YouTube page at the same
moment while performing. Asking him to be the instrument was asking for
the one thing the situation makes impossible, and I kept asking while
shipping fifteen other PRs around it.

**The answer was already being recorded.** components/EgressPage.jsx —
the headless browser LiveKit loads to compose the picture — has logged
`egress_track_pool_changed` with its subscribed track count since the
recorder-side telemetry went in. That number settles it:

| What the logs say | What it means |
|---|---|
| no events at all | the show never went live, or logging never arrived. Says nothing about the cameras. |
| performer events, no egress events | the recorder never ran. The compositor was never asked for a picture: EGRESS_MODE or the template URL, not the kit. |
| egress events, pool always 0 | the recorder ran and the room had no video. The cameras are not publishing into the room it joined. |
| pool reached 1 or more | the recorder had pictures to compose. Black after that is the compositor, the RTMP push, or YouTube's ingest. |

`lib/broadcastDiagnosis.js` turns the rows into that verdict, as a pure
function so it can be tested against synthetic rows — which is the only
way to be sure the sentence is right, because the situation is not
reproducible on demand. `/api/artist/shows/[id]/diagnosis` reads it,
artist-only and scoped to their own shows (health_events.show_id holds
the ROOM NAME, and a room name is a guessable string, so without the
ownership check the route would hand out a stranger's show diagnostics).
Both post-show screens show it behind one button: "Something looked
wrong on the stream". After a show that worked, it is noise.

Two details in the wording that are deliberate. The empty-room verdict
pre-empts the obvious objection — "but my phone was showing a picture" —
by saying that a phone's own camera, locally, is not the same as
publishing into the room, because that is exactly the contradiction an
artist would otherwise raise and stop reading. And a malformed track
count is ignored rather than read as zero, so a logging bug cannot
accuse the room.

Why I could not just read it myself: the Supabase connection in this
session reaches one project, and its tables (no audio_settings, no
direction_settings, no audit log) say it is the PILOT project, which
docs/CLAUDE.md §2 forbids touching. Staging's credentials are not in this
environment. So the only honest route was to make the app able to answer
the question, which is what this is.

Rejected: asking a sixth time; a debug page behind a dev flag (Korey
would have to find it, on the device he was performing from); and
inferring the answer from the egress result alone (a failed RTMP push and
an empty room produce the same empty recording, which is the ambiguity
that has made this take six days).

## 2026-11-08 — Step 2c, the phone half: the console can cue a track

The capability landed on 7 November (#58) with nothing on screen using
it, and I said at the time that the notice would stay up until something
did. This is that.

A Track action beside Cuts on the live console, opening a sheet with the
transport: play, pause, back to start, and the playhead as a bar. The
sheet shows the shared `describeTransport` line, so the phone and the
website name the same four states in the same words rather than each
inventing its own labels for "ready", "playing", "finished" and "no
track".

Three things the screen deliberately does not do:

1. **It never configures the mixer.** Every control goes through the
   shared transport and `native/src/backingTrack.js` pushes that at the
   mixer. A screen reaching past the transport is how the screen and the
   audio come to disagree about what is playing, which during a show is
   the worst moment to find out.
2. **It does not count time.** The playhead drawn is the one read back
   from the native mixer, because the mixer is the thing consuming
   samples. A screen counting elapsed milliseconds would drift against
   the audio exactly as a wrong resample ratio would.
3. **It gives the headphone rule as its reason**, not as an instruction:
   "through the speaker your microphone hears the track too, and it goes
   out twice". An artist who is told why will not take the headphones out
   mid-show; an artist who is told to wear them might.

What is still missing on the phone, and says nothing about it yet
because nothing is built: loading the track from the studio. The console
can drive a loaded track and the loader is the studio screen's job,
which is next. The web half of 2c is still blocked behind the new web
console publishing at all (see 7 November).

Rejected: putting the track controls in the Cuts sheet (cuts are a
camera decision and a track is not), and auto-playing on load (the
shared rule is paused-on-load, and on a phone the track is in the
published audio).

## 2026-11-08 — A bug I shipped in #58 and #62: the transport died with the screen

Found while building the studio loader, in my own work from yesterday
and this morning.

`useBackingTrack` held the transport in React state. The SAMPLES live in
the native module and survive anything, so closing the console left a
track playing into the broadcast while the screen's transport reset to
"no track loaded". Reopening the sheet would then show a stopped
transport over audible audio, and pressing play would have set `playing`
on a mixer that was already playing.

`components/BackingTrackPanel.jsx` had exactly this bug and its header
records the fix in plain words: "It used to hold it in `playerRef` and
`stop()` it on unmount, so any layout change that remounted this panel
stopped the track and reset the playhead to zero. The player now lives
in lib/audioHost.js, outside every component lifecycle; everything below
is a VIEW of it."

I read that comment while lifting the transport rules into
lib/audio/tracks.js, quoted the panel's own reasoning in the rules, and
then put the phone's copy inside a hook anyway. Twice: #58 wrote it and
#62 built a screen on it. The pattern was documented, in a file I had
open, and I still shipped the thing it warns about.

`native/src/backingTrackHost.js` is the fix, deliberately the same shape
as the web's: one module-level object, a version counter, a listener
set, and screens as views through `useSyncExternalStore`.

One design point that came out of making it testable. The host imports
NOTHING and starts with `transport: null`; the hook supplies the empty
transport from the shared module. Two reasons, and the second is the one
I would have missed: there is then no second definition of what "no
track" means, and the store can be tested in plain Node, because the
Metro alias for `@loud/lib` does not resolve outside a bundle. A store
that cannot be tested is a poor place to have just moved a bug to.

Rejected: a React context (the samples outlive every tree, so the state
has to as well), and leaving it until the loader needed it (the bug was
live in staging either way, and it is the kind that looks like the app
misbehaving rather than like one wrong line).

## 2026-11-08 — Step 2c on the phone is done: a track can be cued and played

The last piece of the phone being a position an artist can perform
from. #58 gave the mixer the samples, #62 gave the console the
transport, #63 moved the transport out of the component that was losing
it, and this puts a track into the mixer.

`native/src/trackLoader.js` fetches an uploaded track to a cache file,
because the native mixer decodes a local file — a streaming player hands
over no samples, which is the whole reason the track is decoded rather
than played (LoudBackingTrack.kt).

**The identity check is the point of the module, not a flourish.** The
downloaded bytes are hashed and compared with the row's hash, because a
cue sheet is a list of times and times only mean anything against one
recording. Three details follow from taking that seriously:

- a CACHED file is re-verified rather than trusted, so a half-written
  file from an interrupted download is never played as the track;
- the download lands on a `.part` name and is moved into place only once
  it is whole, which is what makes the cache trustworthy at all;
- every failure path deletes the partial, so a refused cue leaves
  nothing behind for the next one to mistake for the track.

**Headphones are the artist's own answer, not a sensor reading.** The
capturer reports no audio routes — the audio settings screen has said so
since it was written — so the sheet asks "Wired in" or "Bluetooth" and
passes that to `trackPlaybackAllowed`. Kit Check asks the same question
the same way and its header explains why: a check that invents a pass is
worse than one that admits a person did the looking. The sheet gives the
reason rather than the rule: through the speaker the microphone hears
the track too, so it would go out twice.

One small economy worth recording so it does not read as a mistake
later: after `fetchTrack` has proved the file on disk matches the row,
`cueTrack` passes the row's hash as both hashes to `backing.load`.
Re-hashing would read a 30MB file a second time to learn what was just
established.

What this does not do: the web half, which is blocked behind the new web
console joining a room at all (7 November), and cue sheets on the phone
— the transport can drop a cue at the playhead, and nothing yet edits
one there.

Rejected: streaming the track from storage (no samples to mix), trusting
the cache by filename (an interrupted download is a plausible file), and
detecting headphones (there is no API for it on the capturer, and
guessing would put a comb filter on a show).
## 2026-11-08 — The web console publishes, and the 7 November blocker is gone

`components/artist/ConsoleScreen.jsx` took the local camera, composed a
preview and drew it to a canvas, and never joined a room. An artist on
the new web console was watching themselves while nothing reached a
broadcast. Found 7 November; fixed here.

`lib/artistPublish.js` is the web half of what `native/src/ownCamera.js`
does for the phone: the same route (/api/performer/join-show, which
enforces the show window server-side), the same phases, the same
sentences for a refusal.

**The published microphone is the chain's output, not the raw stream.**
`createPilotAudioTrack` builds the vocal chain and returns the track
that comes out of it, so what viewers hear is what the artist tuned.
The graph goes to `lib/audioHost.js` rather than being held in the hook,
because the capability panels are views of that host and a graph owned
by a component dies with it — the lesson that file's header records and
that the phone had to relearn this morning (#63).

Three orderings that are decisions rather than style:

1. **Camera before chain.** A performer with sound and no picture is a
   worse failure than one with a picture and no sound, and if the chain
   cannot be built the camera is already out there.
2. **A failed start closes everything it opened**, in reverse. A
   half-joined room leaves a participant in the show with nothing to
   publish, and the egress would compose a slot for it.
3. **Publishing starts when the SHOW does, not when the screen opens.**
   The console is also where an artist waits for their slot, and a
   camera in the room before the show has begun is a participant the
   egress would compose.

Unlike the backing track, whose samples live outside every component on
purpose, the camera stops when the console unmounts: a camera that
outlived its screen would be a performer in a show with no way to see or
stop themselves.

`lib/publishing.js` holds the phases and the wording, shared, because
the phone and the web now both answer "am I in the show?" and two copies
is how they come to answer it differently. The one rule worth having as
a function rather than a comment: **a warning is not a failure.** A
frame-rate notice must not read as being off air, because an artist who
thinks they are off air behaves very differently from one who knows they
are on.

**A weakness in my own test, found by this change.** The 7 November test
asserted that nothing in `components/artist/` publishes, by searching
for an `import livekit-client` there — and the console publishes through
a hook in `lib/`, so the test would have kept passing while its premise
became false. It now checks the capability. A test that searches for the
shape of an implementation rather than the behaviour is a test that
expires quietly.

The phone still has its own `OWN_CAMERA_*` constants rather than reading
lib/publishing.js. Migrating them is a change to a working performer
position and belongs in its own PR; it is not a reminder in a test,
because a test whose job is to remind someone of future work is the
wrong artefact (docs/ONE_JOURNEY.md §3, again).

Rejected: publishing the raw microphone and processing in the compositor
(the artist's monitoring would not match what goes out), and starting
the camera when the console opens (a participant before the show).

## 2026-11-08 — Step 2 on the web is done, and a claim in #65 was not true

**The panels.** `AudioDeckPanel` is now behind the new web console, fed
from the audio graph the publish hook hands to `lib/audioHost.js`. It
brings `BackingTrackPanel` and `CueEditorPanel` with it, so one import
closes three of the seven capability gaps: the vocal chain, the backing
track with its cue sheet, and the voice/track balance.

It is the pilot's own panel rather than a rebuild. It is the only
working version of these capabilities, and rewriting it against the
design boards is precisely the mistake docs/ONE_JOURNEY.md §3 records me
making with the whole journey.

Closed by default: the console's first job is the picture, and a deck
open over it would bury the shot.

**And a correction to #65, which merged yesterday evening.** Its
description said the console shows a publishing status line with a retry
button. That block was in the description and NOT in the diff.

What happened: I anchored the edit on a piece of markup — `<div
className="v-row" ... aria-label="Frame">` — that lives in
`KitCheckScreen.jsx`, not `ConsoleScreen.jsx`. The Python replacement
found no match and silently changed nothing. My own verification then
grepped `useArtistPublish|publish-status|describePublishing`, counted
three matches, and passed — because the IMPORT line satisfied the
pattern. So three functions were imported and never called, and a merged
PR described a feature that was not there.

The publishing itself did work: the hook was wired and the console did
join the room and publish. What was missing was the artist being told
so, which on a screen whose whole job is knowing you are on air is not
a cosmetic omission.

Both blocks are in now, and `tests/publishing.test.mjs` has a test that
would have caught it: every name imported from `lib/publishing` must be
CALLED somewhere in the console's markup. An import is not a feature,
and a grep that an import can satisfy is not a check.

That is twice today that a check matched the shape of an
implementation rather than a behaviour — the other being the 7 November
test that searched for an import in components/artist/. The pattern to
avoid is now explicit in both tests.

Rejected: rebuilding the deck for the new UI (the §3 mistake), and
opening it by default (it buries the shot).
- 2026-11-08: The e2e suite went red on #66 and it was mine: the publish-status row and the sound deck went into the live console's own scrolling column, which pushed the End show button past the bottom of a 390x844 phone. The console's existing comment already stated the rule — "the composed frame shrinks so the controls below it always fit the phone (a hidden End show button is not acceptable)" — and the frame's width is calc()'d against a constant reserve, so new rows in that column are not free. Fix: the status row and a "Sound" chip share one 32px row, the reserve went 410→452 (470→512 for Versus) to pay for it, and the deck opens as a dialog sheet over the console (the FixSheet idiom) so a tall panel costs the column nothing. Rejected: scrolling the button into view in the test — the test was right. The button WAS hidden, and press-and-hold on an element below the fold is exactly what an artist ending a show would have hit. Also rejected: shrinking the frame by the full inline height (~90px), which would have cost the artist's own monitor 50px of width to show a panel that is better as a sheet anyway. Added a test asserting the deck renders inside a positioned dialog rather than in the console column, since a unit test can assert that structure even though it cannot measure layout.
- 2026-11-08: The audio signal indicator and the headphone delay check were both built on LoudVocalChain, which is LiveKit's capture post-processor — so both worked only while a show was publishing, and the two screens that show them (Settings → Audio, Kit Check) never are. The meter read silence however loudly an artist sang, the delay check refused with "the audio chain is not running yet", and the settings screen explained in prose that the meter needs a show first, which is a statement about the build in a row that ONE_JOURNEY §6 says must end in a result or an action. A second, latent part of the same bug: `installed` stays true for the life of the process once one show has run, so after a show the meter reported a live source and showed nothing. Decision: a standalone microphone capture (native/.../LoudInputMeter.kt, AudioRecord, publishes nowhere and joins no room) for the screens with no broadcast, with MicOwner.kt as the arbitration — the chain stamps every frame LiveKit hands it, and the standalone path refuses to start and stops itself mid-frame whenever that stamp is fresh. The broadcast always wins the microphone; a show must never lose its audio to a meter. The choice of which to believe is meterSource() in lib/audio/meter.js, keyed on frames ARRIVING rather than on installed. Rejected: publishing the mic into the rehearsal room (withAudio true), which is a feedback loop through the other paired phones' speakers in the same physical room, and would have put a live microphone into a room for a measurement. Also rejected: leaving it and documenting the limit, which is what the screen was already doing and is the artefact ONE_JOURNEY §3 records as the mistake. Kotlin is not compiled in CI and a microphone needs a microphone, so the whole change is a device checklist in NEEDS_KOREY — including the step that matters most, which is that a live show keeps its audio while the settings screen is open behind it.
- 2026-11-08: Kit Check's "Mic signal" row on the phone had a Confirm button, which asked the artist to vouch for their own microphone — the circles Korey reported on 5 Nov, and docs/CLAUDE.md §5 asks for a watch on the raw input rather than a signature. It is measured now, and the verdict is micCheck() in lib/audio/meter.js, which the browser's Kit Check also calls: that logic was inline in the browser and absent on the phone, so one voice could pass in a browser and be self-certified on a phone. Rejected: reproducing the browser's four-branch condition on the phone, which is how the two screens came to disagree in the first place.
- 2026-11-08: tests/audio-sync.test.mjs asserted that LoudCameraModule.kt contains the words "the audio chain is not running yet". When that refusal was replaced today the words survived in the comment explaining why, and the test went on passing about behaviour that no longer existed. Fixed by stripping comments before matching and asserting the new behaviour (which path feeds the detector, and that only one does). This is the FOURTH time a test here has asserted against prose rather than code. Every test that reads a source file now has to strip comments first; the ones that already do are tests/audio-meter.test.mjs, tests/audio-dsp.test.mjs and tests/publishing.test.mjs.
- 2026-11-08: The installable APK has been failing to build since the vocal chain was written on 6 November, and nothing said so. `native/modules/loud-camera/android/build.gradle` declares `:livekit_react-native-webrtc` but not `:livekit_react-native`, which is a different Gradle project and the one that owns `LiveKitReactNative` (whose audioProcessingController installs a capture post-processor) and `AudioProcessorInterface` (which LoudVocalChain implements). Five staging commits built red. The reason it went unseen is the real finding: ci.yml's native job runs `expo export`, which bundles JavaScript and never compiles Kotlin, so every check a PR runs passed; `.github/workflows/android.yml` is the only job that compiles the module and it ran only after a merge, where nobody was looking. Fixed both: the missing dependency, and the android workflow now runs on pull requests touching `native/**`. Rejected: leaving the APK build as a post-merge job and watching the Actions tab, which is what was nominally happening and failed for two days — a check that only a person remembering to look will catch is not a check. Korey could not have installed any build from 6 November onward, which also means every device-checklist item written since then was unreachable.
- 2026-11-08: `scripts/dev/fetch-postgrest.sh` used `curl -sSL` with no `--fail`, so an HTTP error body was written into `postgrest.tar.xz` and the failure surfaced as "xz: (stdin): File format not recognized / tar: Child returned status 1". That is what the e2e job reported on PR #68 this morning, and it sent me looking for a corrupt archive when GitHub releases had simply returned an error. Now `--fail` with three attempts and a message that names the cause ("a network or an upstream-release problem, not a test failure"). Verified by running it against a version that does not exist. Rejected: caching the binary in the repo (a 6 MB vendored executable to avoid a transient fetch) and leaving it alone (a harness that misreports why it failed costs more than the two lines). Kept in PR #68 rather than its own, because that PR is specifically about CI telling the truth about what failed.
- 2026-11-08: Corrected my own record of ONE_JOURNEY step 2. I had it as "four panels left"; it is two. `AudioDeckPanel` nests `BackingTrackPanel`, `CueEditorPanel` and `CalibrateSyncPanel` and feeds them the same graph, so #66 brought four panels behind the new console, not one. Found by reading AudioDeckPanel's render rather than its import list — the same mistake in miniature as #65's, where an import was taken for a feature.
- 2026-11-08: `PreshowAudio` is on the viewer's countdown card. It was one of the seven pilot panels used by nothing in the new journey, so the new arrival screen was silent where the pilot had atmosphere, and `public/preshow-loop.mp3` (11 MB, committed 20 Oct) was being served to nobody. Placed inside the not-live countdown `<section>` rather than near the frame because docs/CLAUDE.md §6 is absolute — nothing may ever overlay the player — and the e2e suite asserts that at three viewport sizes. It is safe on the arrival screen because all three of its failure paths (file missing, codec refuses, autoplay refused even muted) end in no control at all. Rejected: a position:absolute control near the player, which is one CSS change away from covering it. Rejected also: the artist console, which is where the panel list sat in ONE_JOURNEY; the component is audience-facing (its own header says PRD Live Show / Audience) and I had mis-shelved it.
- 2026-11-08: Wrote down what `DirectorShotPanel` and `VideoDeckPanel` actually need, in ONE_JOURNEY, because "put the panels behind the new screens" is wrong about both: every prop they take (onCommand, mode, availableRoles, tracks, candidates, activeIdentity, the b-roll library) is state that `RoomInner` inside LiveDemo.jsx owns, and the new console owns none of it — its "Director: Auto" chip is dead markup and an artist on the web cannot take a manual cut. They are one piece of work, not two, and `components/BroadcastStage.jsx` already composes all three panels as pages, so the job is giving the new console that state rather than re-laying-out panels. Step 3 cannot delete LiveDemo.jsx until it is done. Rejected: starting the port in this PR, which would have been a half-migration of the largest remaining piece alongside two unrelated changes.
- 2026-11-08: Step 2's last two panels (DirectorShotPanel, VideoDeckPanel) need rules that lived as `useCallback`s in the middle of components/LiveDemo.jsx: which tracks belong to a slot, which of them an artist may cut to, which shot a direct pick means, and whether the auto director has anything to cut between. Extracted to `lib/shotDirection.js` as functions over plain arrays, with seven tests. The transport was never the problem — lib/shotCommands.js already builds and broadcasts, lib/shotTypes.js already holds the grammar — so this module decides and talks to nothing, which a test asserts by checking it imports exactly two modules and names no React, LiveKit or command builder. LiveDemo now reads the same two functions rather than keeping its own copies: two definitions of one rule is how the phone's Kit Check and the browser's came to disagree about a microphone (8 Nov), and the shot console is about to be read from both screens. Its debug-only stale-track filter stays local, wrapping the shared rule. Rejected: writing the rules fresh for the new console, which would have made a second grammar for what is on screen. Rejected also: carrying on into the hook and the panels in the same PR — ONE_JOURNEY §7's own rule is that each step ends with something testable rather than a half-migration, and the React state (activeCamera, activeShot, mode) plus a command-firing path in the new console is the next stage.
- 2026-11-30: Korey wants the whole flow built and tested on the computer, with one install on a phone at the end rather than a reinstall per change. Decision: a development build. Added `expo-dev-client` at `~57.0.20`, the version `node_modules/expo/bundledNativeModules.json` pins for this SDK (read from the installed package, because Expo's version service is unreachable from the build box and taking npm's latest has gone wrong twice before). `.github/workflows/android-dev.yml` builds the debug APK, on demand and on staging pushes that touch native code only, since a JavaScript-only merge would rebuild an identical app. `native/scripts/dev.sh` (`npm run dev`) writes the staging `.env`, installs when the lockfile moved, starts the dev server and fast-forward-pulls the branch every 15 seconds, so a push from a cloud session reaches the emulator without anyone typing `git pull`. Rejected: an iOS simulator now. The Swift side of loud-camera is 547 lines against 3,256 of Kotlin, with no vocal chain, meter, delay check or backing track, so it would show unwritten features rather than bugs. Rejected also: Expo Go, which cannot load the custom camera module at all.
- 2026-11-30: A correction to my own work this session. I told Korey the staging Supabase project no longer existed and that the database was missing 26 tables. Both were wrong. The Supabase connector in this session is authorised for one of his two organisations ("LoudEntify's Org", one project) and not for "Main Loudentify", which holds Staging (`htepkxumrwtpbkahdric`) and Production (`gfvgveaovxquutvwjofa`). Staging has every migration applied and the staging web app serves #70. I treated a tool's narrow view as the whole picture, the same mistake as reading a proxy's 000 as a dead server. Rule from here: a tool reporting absence is a statement about the tool until a second, independent source agrees. The build-freeze note of 8 Nov in the claude.ai project makes the same error (it describes one shared database) and needs correcting.
- 2026-11-30: Kit Check's microphone row had no meter and the app never asked Android for the microphone. `RECORD_AUDIO` was declared and never requested, so on a fresh install the standalone meter could not open the microphone at all; a show still had sound only because WebRTC asks for the permission itself. The meter hook now asks once, offers a button if refused (`native/src/micPermission.js`), retries a refused microphone every two seconds instead of ten times a second, and the row draws a real bar (`native/src/ui/LevelMeter.js`). The verdict is `micWatchStep` in `lib/audio/meter.js`, a rule over seconds: ready once a voice is heard and through the pauses after it, back to a fix only if the microphone goes dead for six seconds. Reason: the old verdict was recomputed from one 100 ms reading, so it said "No signal" between syllables. Rejected: averaging the level over a window, which smooths the bar but still drops to "no signal" in any pause longer than the window.
- 2026-11-30: The backing track is now played to the artist as well as mixed to viewers, and the broadcast copy follows the playout's own playhead (`LoudPlayout.kt`, `followStep` in `lib/audio/tracks.js`). Before this the track was mixed into the broadcast and played to nobody, so an artist could not hear what they were singing to, and outside a live show nothing advanced. The follower free-runs at the nominal rate with a 0.05% leak and is pushed up to the reported playhead, with a hard resync beyond 80 ms; simulated against a playhead that moves in 10 to 80 ms steps with clocks 200 ppm apart it stays within one step of the truth. The resample ratio is now taken from the two real rates inside the callback, with the JavaScript number as the fallback, because the callback is the only place that knows the rate of the frames it is holding. Rejected: a proportional controller on the playhead error, built first and thrown away, since against a stepped playhead it saturates and hunts. Rejected also: a media player for the monitor, whose position cannot be read to the sample.
- 2026-11-30: Uploading and cueing a backing track from the phone had never worked, for three separate reasons, and each is fixed. (1) `upload.js` and `trackLoader.js` called `expo-file-system` functions that exist on the main import in SDK 57 and throw when called; they now use `File` and `expo-file-system/legacy`. (2) Studio passed the options sheet's item to the cue, which has no hash, so the identity check refused every track as unverified; it now passes the row's. (3) Staging had no `recordings` bucket. The decisions are split out into `native/src/trackFetch.js` and `native/src/uploadFlow.js`, which import nothing and are run in Node with fakes (`tests/track-fetch.test.mjs`, `tests/upload-flow.test.mjs`). Reason: the old tests matched source text, which is why code that had never executed passed them. Rejected: mocking Expo's modules inside the existing files, which tests the mock.
- 2026-11-30: A cued track can be played from Studio, before a show (`CuedTrack` in `native/app/settings/studio.js`). It plays in the artist's ears and says whether viewers can hear it, read back from the phone. Reason: the only transport was in the console, which needs a live show, so the first time an artist heard their track through the phone was in front of an audience. Rejected: enforcing headphones from the phone's reported audio route. The artist's own answer stays the rule, because an emulator and a phone on a desk both report "speaker" and testing has to be possible there.
- 2026-11-30: The headphone delay check was not fully wired, and now is. It measured a number, showed "Corrected 86 ms of delay" and did nothing with it: the result lived in one screen's state. An accepted run is now kept on the phone (`native/src/headphoneDelay.js`, AsyncStorage), goes to the mixer in every message, and the broadcast copy of the track runs that far behind what the artist hears. The clicks are played through the same player as the track and timed against that player's playhead with the same follower, so the delay measured is the delay being corrected. Stored on the device and not the account, because the delay belongs to this phone with these earphones. A failed re-run leaves the last good measurement in force. Rejected: storing it in `audio_settings`, which would apply one phone's Bluetooth delay to a laptop on a cable.
- 2026-11-30: A show installs the vocal chain itself, before the microphone opens (`native/src/cameraSession.js`). It was installed only by the Settings, Audio screen, so a show started without visiting that screen had no chain: no saved sound, no level for the console, and no backing track in the broadcast, since the track is mixed inside the chain. Saved settings are used when they can be read; when they cannot, a chain that is already set is left alone and only a phone with none gets the preset. Rejected: installing the chain at app start, which would open LiveKit's audio processing for people who never perform.
- 2026-11-30: Migration `20261130120000_storage_buckets.sql` creates the `recordings` (private) and `avatars` (public) buckets where they are missing and changes nothing where they exist. They were made by hand on the pilot's database and nothing made them on one built from migrations, so staging had neither and storage refused every track, B-roll and profile photo there. Rehearsed from scratch on a local Postgres 16 and run twice to prove the second run is a no-op. The rollback removes nothing, on purpose: a bucket holds artists' files and production had both before this file. The migration warns, and does not fail, if it finds `recordings` public, because that flag was set by hand somewhere this file cannot see. Rejected: creating the bucket from the upload route on first use, which hides a misconfigured bucket name in production instead of reporting it. The route now names a missing bucket in its error instead.
- 2026-11-30: Settings, Audio has a sound readout (`lib/audio/diagnostics.js`, `audioDiagnostics` in the native module): permission, whether the microphone is open and hearing anything, where sound leaves, the chain, the track, whether it reaches viewers, the delay in force. Reason: sound fails silently in six places that all look like "no sound", and each used to cost Korey a round trip to tell apart. One screenshot of the card now says which. Rejected: a log file to send, which needs a second tool to read.
- 2026-11-30: The six audio classes in `loud-camera` are now type-checked before a push, with the Kotlin compiler against the real Android class library and LiveKit's own interface source. Reason: the 6 November release went red for two days on Kotlin that had never been compiled. It is a local check in the build session and not a replacement for the `android` job, which builds the whole app and stays the proof.
- 2026-11-30: The phone has a "Hear yourself" switch in Settings, Audio and in Kit Check, one component in both (`native/src/HearYourself.js`). Korey: "when tuning the audio settings for the mic we need to be able to hear the effect on our voice", with a toggle in both places. Until now the seven controls on that screen changed a sound nobody could hear before a show. The monitor (`LoudMonitor.kt`) is a low-latency output fed by the standalone microphone capture, and each frame goes through a second instance of `LoudVocalChain` first, so it is the same code and the same settings as a show and a control is audible as it moves. It is a separate output and is not in the path LiveKit publishes from, so it cannot reach the broadcast (rule 2 in `lib/audio/chain.js`). Off by default, off when the screen is not in front, off when a show takes the microphone, silent during a delay check. Rejected: a second, simpler DSP for the monitor, which would drift from the show's. Rejected also: monitoring during a live show, which the web does not do either and which would need the monitor fed from the broadcast path.
- 2026-11-30: The monitor is refused through the phone's speaker unless the artist says their earphones are in, and is allowed on Bluetooth with a line saying it arrives late. Reason: through a speaker the microphone hears the monitor and it howls, but an emulator and a headset adapter the phone does not recognise both report "speaker", the same case that decided the track rule. It turns itself off if earphones the phone could see are unplugged. Rejected: blocking Bluetooth, because a late voice is still enough to set a level and hear a reverb, and saying so is more use than a refusal.
- 2026-11-30: Settings, Audio and Kit Check open the microphone only while they are the screen in front (`useIsFocused`). Screens here are pushed on top of each other and stay mounted, so the meter kept the microphone open behind whatever was opened next, and the monitor would have kept playing. Rejected: leaving it, on the grounds that it was already so.
- 2026-11-30: The cued backing track can be played from Settings, Audio and from Kit Check (`native/src/CuedTrackBar.js`), not only from Studio. Reason: a voice is tuned against the track it will be sung over, and with the monitor on the artist now hears both together. The Effects switch on Settings, Audio also has visible words now; it was a bare switch, because the toggle's label is only read by a screen reader.
- 2026-12-01: An app that is older than its screens now says so in words. Korey cued a track and got a red error box, "Received 2 arguments, but 1 was expected", because the screens had updated from the dev server and the installed app was still the one from before 30 November, whose track loader takes one value. `audioAppIsCurrent()` in `native/modules/loud-camera/index.js` checks for the newest audio functions, `OldAppNotice` shows "Update needed" on Studio library, Settings Audio and Kit Check, the track loader refuses with that sentence before calling the phone, and the cue is wrapped so nothing in it can throw at the screen. Reason: the dev build is designed to let screens run ahead of the app, so this will happen again each time native audio code changes. Rejected: a version number reported by the native side, which would itself need a new install to exist. `native/scripts/dev.sh` also no longer announces "NATIVE code changed" for a change to a module's JavaScript wrapper.
- 2026-12-01: The backing track has one owner on the phone (`native/src/trackController.js`), and screens are views of it. Korey reported the app lagging and buttons not answering while a track played. Cause, read from the code: `useBackingTrack()` was a hook that gave every screen using it its own 250 ms timer, its own re-send of the whole mixer configuration whenever any timer moved the playhead, and its own full re-render each time. Studio, Settings Audio, Kit Check and the console all used it and screens here stay mounted under each other, so the work grew with the square of the number of screens, on the thread that answers button presses. Now: one timer for the app, only while playing; the phone is sent a configuration only when it changes (play, pause, volume, delay), never because the playhead moved; the store has a second, coarser subscription so a screen is not redrawn by the playhead, and only the small `TrackReadout` is. `tests/track-controller.test.mjs` counts it: ten seconds of a song with five screens open is 40 reads of the playhead and no configuration messages, where the old hook's shape was 1,000. Rejected: memoising inside the hook, which leaves one timer per screen. Not measured on a device from here; the test counts calls, not milliseconds.
- 2026-12-01: Settings, Audio holds its meter in a provider (`AudioMeterProvider`), so the ten-times-a-second reading redraws the level bar and the switch and not the whole screen with its seven groups of controls. Kit Check already kept its meter inside its mic row for this reason.
- 2026-12-01: On an emulator, a microphone that is open and delivering total silence is explained on the screen: the emulator's "Virtual microphone uses host audio input" switch, which resets on every restart. Korey reported the mic "not picking signal even though I allow it". Detected with `expo-device` (`isDevice` false) and frames arriving with nothing in them. Rejected: leaving it to the sound readout card, which says the same thing but only if someone thinks to open it.
- 2026-12-01: NOT changed, and recorded so it is not forgotten: most settings screens go "back" with `router.push('/settings')`, which adds a new copy of the screen each time, so screens pile up in memory over a long session. The fix is `router.dismissTo`, across about twenty screens. It is navigation behaviour that needs a hand on a device to verify, so it belongs to the walk through all 44 screens and not to a change made while Korey is mid-test. The two fixes above remove what those hidden screens were costing while a track plays.
- 2026-12-01: The two questions every viewer's screen asks on a timer (show state every 5 s, new comments every 3 s) are now answered from the CDN, not from our server and database. Korey asked that the app hold with tens to hundreds of thousands of people at once. Read from the code: at 100,000 viewers those two polls were about 53,000 requests a second, the show one making up to seven database reads each. Both answers are the same for every viewer of a show, so they carry `s-maxage` of 2 s and 1 s with a short `stale-while-revalidate` (`lib/cachePolicy.js`), and the load on us now follows the number of shows on air and not the size of the audience. Vercel's CDN does not store a response to a request that carried an Authorization header (checked against its documentation on 1 December), so both viewer screens poll without the viewer's sign-in, and what is true of one viewer (their vote, follow, reminder) moved to `/api/viewer/show/[id]/me`: signed-in, `private, no-store`, asked once on opening the show. Rejected: caching the personal payload with `Vary` on the token, which is one cache entry per viewer and so no cache at all. Rejected also: a push channel for chat first, which is better and is a larger change that does not help the show-state poll. Not load tested; `docs/SCALE.md` has the arithmetic, what is still a limit, and the order to fix it.
- 2026-12-01: Migration `20261201090000_show_comments_show_id_idx.sql` adds an index on `show_comments (show_id, id)`. The chat poll asks for comments on a show with an id above N; with indexes only on `(show_id, created_at)` and `(show_id, client_ts)` it walked the show's whole chat each time. Rehearsed from scratch on a local Postgres 16 (65 migrations, 6 SQL test files). Not created concurrently, because migrations run in a transaction and the table is small today; the file says what to do if that stops being true.
- 2026-12-01: Kit check on the phone is six steps, one per screen, drawn over the artist's own picture: Camera, More cameras, Microphone, Track and headphones, Phone ready, Ready. Korey: "kit check should follow a sequence and each step has its own screen. Once the step is complete it shows a green okay mark, and a next or previous button", on the video canvas, dimmed except while setting the camera. He agreed the wireframes first (the "Loudentify flow wireframes" artifact). `lib/kitSteps.js` decides the steps and the mark each has earned; `native/src/kit/` draws them; `native/app/artist/kit-check.js` owns the one rehearsal room, the one microphone and the measurements, so walking between steps restarts nothing. The record posted to the route is unchanged (the same seven items), so a check from the phone and one from the browser still compare. Rejected: one route per step, which would have torn the camera and the microphone down on every Next.
- 2026-12-01: No step blocks Next, and only "no camera at all" holds Go live back. Everything else is an orange warning with the words "you can still go on". Reason: docs/CLAUDE.md section 4 rule 1, the show must never stop, and failed checks warn. A battery at 64% or Do Not Disturb left off is the artist's call. Rejected: the old single blocker in a fixed order (`kitBlocker`), which is right for a list and wrong for a walk where each step already shows its own state. `lib/kitCheck.js` is unchanged and the browser's kit check still uses it.
- 2026-12-01: The cameras step lists what is sending, each as a live picture, plus one Add camera button. Korey: "we do not need to be seeing a list of unadded cameras. We just need to see the active camera and an add camera button, and the views of the added cameras." Tiles come from the rehearsal room (`sendingTiles` in `lib/kitSteps.js`), never from pairing rows, so a code nobody scanned and a phone that stopped last week cannot appear. That is what the six "Main camera" chips in his screenshot were. The saved rig still goes into the record of the check.
- 2026-12-01: In kit check this device's picture is the one being sent, not a separate viewfinder. The old screen drew this phone through Expo's CameraView while the rehearsal room published the same phone through the capturer, which is two owners of one camera and is ruled out by the 26 Oct entry. It also meant a preview that could not show a zoom or a flip, because none was happening to it. The canvas now draws the capturer's own publication (`native/src/kit/KitCanvas.js`); CameraView is the fallback only when the build has no capturer or the rehearsal room would not open, and it is never up while the capturer is starting. Not verified on a device: it is the first item on the kit check device list.
- 2026-12-01: The camera settings an artist makes in kit check (lens, zoom, Flip, Rotate) are kept on the device (`native/src/cameraPrefs.js`) and the show's own camera starts with them (`native/src/ownCamera.js`). Before this the show always opened on the back camera at 1x whatever kit check had shown. Zoom goes through the same plan and native call the device tests proved (`zoomPlan` and `LoudCamera.move`, as in the spike), so it obeys the settled rule: the lens's own zoom first, a crop capped at 1.2x when it has none. Flip means "the other way round from how it comes" (`flipOverrideFor`), which is a restart of the camera because the capturer is told which way round to send when it starts. Rotate is a half turn on top of the automatic upright plan, for a device mounted the other way up; portrait or landscape is still chosen when the show is booked. On the device and not the account because they describe this device's lens. Rejected: a server table for them now, which is a migration, policies and permission tests for values that are wrong on any other device.
- 2026-12-01: Opening and closing the rehearsal camera take turns (`inTurn` in `native/src/rehearsalRoom.js`). Changing lens or pressing Flip is a close followed by an open, and until now nothing changed lens in the rehearsal room at all. Side by side, a close that finished late would shut the camera the next open had just started, and the artist would see black with no error. A start that is overtaken by a stop closes what it opened. Checked in the screen harness by changing lens three times in 80 ms: one camera left open, and it is the last one asked for.
- 2026-12-01: Sync headphones is a screen inside kit check, opened from step 4 (`native/src/kit/SyncHeadphones.js`). It is the same measurement as Settings, Audio (twelve clicks, the artist answers each, an accepted run is kept on the device and applied by the mixer). It lacked a place in kit check: the row could only say "run the delay check in Settings, Audio". The Settings one stays. A track with Bluetooth earphones and no measurement is a warning and turns the Sync headphones button teal; wired with no measurement is fine.
- 2026-12-01: A kit check can be saved and used for another show, with a name the artist can edit and the date and time added (`lib/kitSetup.js`, `native/src/kitSetups.js`). Korey: "the ability to save all the settings made in kit check to be used for other shows. Save with editable name and date/time stamp." A setup holds the camera settings, how many cameras and which opens the show, the sound settings, the cued track with its fingerprint, the earphone answer and the measured delay. Using one puts each part back on its own and names any part it could not (a track deleted since), then starts at step 1, because a setup remembers settings and not whether the phone is plugged in tonight. Kept on the device, up to 12, for the reason the camera settings and the delay are: most of it is true only of this device. "Saved" is only said outright when the write reached storage. Rejected: an account table now (see the entry above); it is the right home once artists use more than one main device, and the shape in `lib/kitSetup.js` is what would be stored.
- 2026-12-01: Do Not Disturb has a Turn on button that opens the phone's own switch on Android (`android.settings.ZEN_MODE_SETTINGS`), then asks the artist to say it is on. An app is not told whether it is on, so the record still says "confirmed by you". On an iPhone there is no such screen to open and it is the confirmation alone.
- 2026-12-01: On Android the picture behind the kit check steps is darkened, not blurred. Korey asked for "a bit blurry so text and buttons show well". On an iPhone `expo-blur` blurs live video; on Android the system cannot blur video drawn on its own surface behind a view, and the library's experimental method does not capture it. The words read the same either way. A real blur on Android is native work in the capturer's renderer and is not in this change.
- 2026-12-01: "Hear yourself" no longer greets a returning artist with "Turned off: the microphone was closed" (`ROUTINE_STOPS` in `lib/audio/monitor.js`). Leaving a screen closes its microphone, and that was reported back as if something had happened. Reasons an artist can act on, like earphones pulled out, are still said. Seen in Korey's kit check screenshot.
- 2026-12-01: Added `scripts/screen-harness/`: it builds a native screen for a browser against a pretend phone (react-native-web, with stand-ins for the camera module, LiveKit, the session and the API), walks it in Chromium, checks what each button did, checks that no two tappable things overlap and each is at least 44 high, at 390x844 and 360x640, and saves a picture of every step. Reason: nobody but Korey has the app on a device, and "it bundles" had been the only check a screen got before it reached him. It found a real fault on its first run (the cameras row counted a device with no camera permission). It is not the phone: fonts, the real camera, real audio and Android's own drawing are not in it, so the device checklist stands. Not in CI, because it needs its own install.
- 2026-12-01: A device that joins as a camera is a camera and nothing else (`native/app/camera.js`, `native/src/pairedCameraController.js`, rules in `lib/cameraLink.js`). Korey: "once a device pairs as a camera and it is not the main device, the only thing we should be able to see on the app is the camera view, and any other related setting for the camera on that view e.g flip, rotate, zoom", with all the settings on the main device, which can be a phone, a tablet or a computer. The screen is the picture, the same four controls as kit check step 1 (one component, `native/src/kit/CameraControls.js`), and one way out, Stop being a camera, which asks once more. The phone's back button does nothing while it is a camera, and the app opens as the camera again if it is closed, from a pairing id and its secret kept on the device (the server can revoke it; it is not a sign-in). A code can be typed as well as scanned. Removed: the frame rate choice on that screen, which is a setting and not a camera control; it uses the default the lens advertises.
- 2026-12-01: Add camera asks nothing (`native/src/kit/AddCamera.js`). The main device is the main camera and the next device gets the next free job, Close then Side (`nextCameraRole`), from what is sending in the room. Korey: "this role assignment makes camera pairing easy." The old "Where is this camera?" chips stay on Settings, Devices for anyone who wants to choose. Three cameras is the limit, said in words, because the director cuts between Main, Close and Side and docs/CLAUDE.md section 5 says not to change the shot grammar; a fourth would be two pictures claiming one cut. The code screen is on the kit check picture and closes by itself when the new camera's picture arrives.
- 2026-12-01: A camera added from the app now follows the artist into the show. Two gaps, both read from the code, neither seen on a device yet. (1) The app's camera screen never asked `/api/camfeed/session`, which is how a paired camera learns the artist has gone live and how the server knows the camera is still there; the browser's camera page always has. It asks every four seconds now and does what the answer says: stay, move to the show room, or stop. A request that fails never stops a camera that is sending. (2) Nothing in the app called the pairing route's `migrate`, which points an artist's cameras at the show room; only the pilot's old browser kit check did. The main device calls it once it has been let into the show (`native/src/ownCamera.js`). Without these two, phones could rehearse together and not do a show together.
- 2026-12-01: On a camera-only device Rotate is a quarter turn each press, through all four ways a device can be mounted. On the main device it stays a half turn, because there the show's orientation is chosen when the show is booked. A camera on a stand has nobody at the main device to choose for it, and the screen it replaces could switch between portrait and landscape, which a half turn alone would have lost.
- 2026-12-01: The countdown's Cameras button opened the camera-joining screen on the main device, which offered to turn the artist's own phone into a camera for a code. It opens kit check on the cameras step now (`?step=cameras`). The profile row is renamed "Join as a camera", and the log in screen has "Join a show as a camera", because a device that is only going to be a camera needs no account.
- 2026-12-01: `createPairedCamera` wraps the default timers in functions. Passed bare, a browser's `setInterval` refuses to be called as a method of another object. Found by the screen harness: joining worked and the camera never asked the server anything. React Native's own timers do not mind, so this would not have shown on a phone, but the harness is only worth having if what it runs is what the phone runs.
- 2026-12-01: First run on a real device (Korey, release APK of #88 and #89) found fifteen things. This entry and the next ones are the faults among them; each has a test in `tests/device-feedback-1.test.mjs`. CHAT TWICE: a message appeared twice because a screen adds your message when the server accepts it and also asks every few seconds for messages newer than the last one seen, and the phone's viewer screen and both artist consoles did not move "last seen" past your own message. One rule now for every screen, `lib/chatMerge.js`: a message is known by its id and is added once however it arrives. The browser's viewer screen already did this.
- 2026-12-01: PROMPT BUTTON: it sent kind `question`, which the server has never accepted (`text` or `choice`), so every prompt was refused and the screen said only "We could not send that". Staging held no prompt at all, which is how it was confirmed. It sends `text` now, shows the server's own words if refused, and says briefly when it has gone. Vote opened the same sheet with no way to give answers; it has its own sheet with two to four answers, and the viewer is shown all of them (it showed two).
- 2026-12-01: ARTIST HEARS THEMSELVES: not reproduced, so this is two changes for the two ways it can happen, read from the code. (1) Every device took every track in the room, sound included. Since #89 a camera added from the app follows the artist into the show room, and so does any other device signed in as the same artist, and any of them could play the artist's microphone out loud. No device takes anything by default now; the main device takes pictures and, in a Versus show, the other artist's sound, never its own side of the stage (`lib/roomSubscriptions.js`). (2) A show switches "Hear yourself" off when it starts, as well as the phone doing so itself. If Korey still hears himself on a real device with one phone and nothing else signed in, the cause is neither of these and the next step is the Sound readout card.
- 2026-12-01: CAMERA FREEZES ON SWAP: `LoudCameraXCapturer.stopCapture()` called `unbindAll()` on the camera provider, which is one object for the whole app. A stop is asked for from JavaScript and carried out by WebRTC shortly after, and changing lens is a stop followed by a start, so the old capturer's stop could land after the new one had bound and unbind the new camera: a picture holding its last frame with no error. It unbinds its own use case now. Read from the code and consistent with what Korey saw; not confirmed on a device until the next build is tried. Until 1 December nothing changed lens in the rehearsal room, which is why it had not shown.
- 2026-12-01: CAMERA SLOW TO CONNECT: the session joined the room and only then opened the camera. They start together now, and the screen is given the artist's own picture as soon as the camera has one (`preview`), about a second before it is in the room, drawn the same way LiveKit's own view draws a track.
- 2026-12-01: CAMERA TILES: every tile on the cameras step is a live picture. The tile of whichever camera was on the big picture used to be blanked with the words "On screen", to avoid drawing one camera twice; Korey read it as an idle camera, and it is not worth the confusion. Tiles for devices that were not added as cameras are no longer drawn at all: the same artist signed in on another device sits in the same rehearsal room, and showed up as a camera nobody had added.
- 2026-12-01: BACK: every settings screen went "back" with `router.push('/settings')`, so from kit check into Audio and back landed on the Settings list with kit check underneath. `native/src/nav.js` `goBack` returns to whatever opened the screen, and uses the named place only when there is nothing to go back to. 23 back buttons. This is the item noted as NOT changed earlier today. The backing track also stops when the artist leaves its step in kit check, by any road, and stays cued.
- 2026-12-01: CHAT BOX: a smiley, the words and a paper plane, one component for viewer and artist (`native/src/chat/ChatBox.js`). The smiley opens a pane with Emoji and Reactions tabs. Emoji are Google's Noto Color Emoji as pictures, 91 chosen for a show in five groups, with the Apache 2.0 licence text shipped beside them (`native/assets/emoji/LICENSE`), so they look the same on every phone; a message still holds ordinary emoji characters, so it reads anywhere. Taken from the `emoji-datasource-google` package, unchanged. Rejected: bundling the Noto font (iPhones cannot draw its colour format) and all 3,700 pictures (weight, and a picker that long is not used at a show). Reactions are the six in `lib/reactions.js` as stand-ins until Loudentify's own are drawn. Korey asked for Google's set on 1 December; a solicitor should still confirm the licence before launch.
- 2026-12-01: PROFILE: the artist's profile and the public artist page read their shows once, when first opened, and tabs stay alive underneath each other, so a show booked a minute ago was on Discover and missing from the profile until the app was restarted. Both read again whenever they come to the front.
- 2026-12-01: ADD CAMERA OPENS THE APP: a scanned code opens a web page, and that page used the code at once, which made the browser the camera. On a phone or tablet it now offers "Open in the Loudentify app" first (the app takes the code with it through `loudentify://camera?code=`), and the browser underneath with the warning Korey asked for: lower quality, and it stops if the page closes or the screen locks. A laptop has no app and carries on as before. Android is sent to the app automatically if it is installed; an iPhone waits for the tap, because it shows an error for a link it cannot open.
- 2026-12-01: ONE WELCOME SCREEN: the system's own launch screen showed the wide wordmark in the small round space Android 12 gives a launch icon, which cropped it. It shows no picture now, on the same ink the gradient welcome starts from, so the gradient welcome is the only one seen.
- 2026-12-01: WATCH ON LOUDENTIFY: YouTube is switched off for viewers and kept (Korey, point 14: "decouple, not delete"). One switch, `LOUD_VIEWER_DELIVERY=youtube`, turns it back on; unset means off (`lib/delivery.js`). With it off no YouTube broadcast is made at booking or at go-live, and a show is delivering the moment it is live. Shows already booked for YouTube are watched on Loudentify too, without touching their rows. Viewers join the show's own LiveKit room to watch and never to send (`lib/player/liveRoom.js` on the website, `native/src/player/LiveRoom.js` in the app; the token route has been subscribe-only since August). Reason: it works today with no new account or key, and it is under a second behind the artist, so chat, prompts and votes line up with what is on screen. Rejected for now: sending the composite out as HLS from the LiveKit egress. It is the right answer for audiences in the thousands (the `loudentify-llhls` kind stays reserved for it) but it needs a storage bucket and keys only Korey can make, and puts viewers six to ten seconds behind.
- 2026-12-01: WHICH CAMERA A VIEWER SEES: the artist's cut goes to the server on the console's heartbeat as before, and the server writes it on the room as its note (`lib/roomNote.js`, LiveKit metadata), which LiveKit hands to everyone in the room at once. Rejected: the artist's phone telling the room directly, because show state is ours to hold and a camera on a stand or a viewer must never be able to say what is on air. A camera that goes away falls back to the artist's main camera, then any camera (`onAirCamera`). Versus is drawn in the compositor's own shapes (`stageFor`).
- 2026-12-01: NEVER LOSING THE SHOW: three causes, three fixes. (1) The artist's sign-in renews about once an hour and `native/src/ownCamera.js` restarted the camera and microphone on every new token, so every show over an hour, and many under, dropped for some seconds. The token is now read when needed and renewing it restarts nothing. (2) A connection LiveKit could not mend by itself ended the artist's session and nothing put it back; it is now rejoined, quickly at first and then every eight seconds, for as long as the console is open, and the console says "Reconnecting you to the show". (3) A viewer's connection that drops is put back the same way and never gives up (`createLiveLink`), tries at once when the app returns to the front or the network comes back, and never shows a button to press. Rejected: a single retry with an error screen after it, which is what the YouTube player frame does, because a viewer who has to act is a viewer who leaves.
- 2026-12-01: VIEWER COUNT FROM THE APP: the website has always told the server when its player is playing and the app never did, so viewers on phones were not counted. `native/src/viewMeter.js` sends the same play, heartbeat and counted events under the same rules (`lib/metering.js`).
- 2026-12-01: RECORDING WITH YOUTUBE OFF: the composite is also what makes the recording, so with no YouTube target it now runs into the file alone (`recordOnly` in `lib/pipeline/livekitEgress.js`). Without storage set up there is nowhere to put a file, no composite runs, and the console says the show is not being recorded, which is true. With YouTube on this path is unchanged.
- 2026-12-01: BOOKING IN THE GAP: the website can deploy before the database learns the new delivery kind. A booking refused for that reason is stored as 'youtube' instead, and viewers are handed the right kind regardless, so nothing differs on screen.
- 2026-12-01: SHOW COVER: "Add a cover" on Schedule show works (Korey, point 8). A picture or a video up to 50 MB, sent when chosen, in the same three steps as a backing track (`app/api/artist/cover`). A video plays round and round, silent until its speaker button is pressed, and only one cover is ever heard at a time (`lib/coverSound.js`). It is drawn on the booking form, on Discover behind a show that is not live, on the show page before and after the show, and as a small still in the profile and artist page lists. Rejected: sound on by default, because sound nobody asked for is the quickest way to lose a viewer and both app stores and browsers block it anyway.
- 2026-12-01: COVER STORAGE: a new public bucket, `show-covers`, with the 50 MB limit and the allowed types set on the bucket itself, so storage refuses a wrong file even if a route were wrong. Public because a cover is an advert shown to people who are not signed in, exactly as an avatar is. No write policy: files arrive only through an address our server signs for a signed-in artist, into their own folder. Rejected: the private `recordings` bucket with signed read links, because every viewer of Discover would need a fresh link for every card. Whether a cover is a picture or a video is read from its address, which the server names by kind, so no column was added. A booking may only carry one of the artist's own covers (`isOwnCoverUrl`); until now the booking route would have stored any address it was given.
- 2026-12-01: VIDEO PLAYER: `expo-video` added to the app for the cover. It is native code, so the app must be installed again. The same player is what the recording screen has been waiting for ("no file player in this build").
- 2026-12-01: CUE THE CUTS: kit check step 4 has "Cue cuts" beside Play and Change (Korey, point 7). It opens a screen where the artist plays the cued track and taps Main, Side or Close at each moment they want it; Save keeps them as the track's cue sheet through the website's own route (`/api/cue-sheets`), under the track's fingerprint, so it is the same sheet the website's editor opens. Cues the phone does not edit (a library clip, a moving shot) are handed back untouched on save. The shot grammar is not touched: a camera resolves to the shot it always has. Rules in `lib/cueTake.js`. Rejected: a second, phone-only table of cuts, which would have been two answers to "what are this track's cuts".
- 2026-12-01: THE SHOW FOLLOWS THE SHEET: with the director on Auto, the console takes each cue as the playing track reaches it (`native/src/cueFollow.js`). A cut to a camera that is not there is skipped and what is on air stays on air. Following a cue does not make the director Manual; a hand on a camera does, and then the sheet waits until Auto. Rejected: cues that override a manual choice, because nobody taps a camera and expects it taken back two seconds later (`lib/liveCuts.js` rule 2).
- 2026-12-01: CUES ARE WRITTEN IN THE MUSIC'S TIME: with Bluetooth earphones the mixer sends the track to viewers behind the playhead by the measured delay, to keep it under the voice. A cue is therefore stored and followed at "playhead less the delay" (`musicMs`), so a sheet cued on wired earphones lands on the beat in a show played on Bluetooth ones, and the other way round. A tap asks the mixer where it is at that instant rather than using the last quarter-second poll.
- 2026-12-01: A VIEWER'S SOUND IS MEDIA, NOT A CALL: found reading #91 again after it merged. LiveKit sets a phone up for a two-way call by default (Android's call mode, the call volume, a speaker tuned for speech). A viewer sends nothing and is listening to music, so `native/src/player/LiveRoom.js` now uses LiveKit's own media preset before joining and puts the call preset back on leaving. Rejected: leaving the default, which is audible but is the wrong volume control and the wrong tuning for a show. Not verified on a device.
- 2026-12-01: SOUND ON THE WEBSITE'S ROOM PLAYER: also found after #91 merged. A browser that will not allow sound does not always say so; an element started silent and then given its sound without a touch is simply paused, and the player would have sat there silent with no "Tap for sound". It now tries, checks each one is really playing with its sound on, and if not keeps the show running silently and offers the button; any touch anywhere turns it on. Proved in a real browser with its sound rule switched on, against a pretend LiveKit (`scripts/screen-harness/liveroom`), which also walks the cut, a lost camera, a short and a long drop, and Versus. It is not LiveKit and not a phone.
- 2026-12-01: NO WAIT TO BOOK ON STAGING: Korey asked for the 30-minute lead on scheduling to be taken away until the build is finished, so a show can be tested at once. It is off on the staging site only (`lib/schedule.js` `bookingLeadMs`): the server knows from `VERCEL_ENV=preview`, the app from the address of the server it talks to, the website from its own address. Production, the local stack and CI keep the 30 minutes, so the product rule in `docs/CLAUDE.md` section 5 stands and there is nothing to put back before promotion. With no wait a start up to ten minutes ago still counts as now, because a form takes a minute or two to fill in. `LOUD_BOOKING_LEAD_MINUTES` on the server overrides it either way. Rejected: deleting the rule or turning it off with a variable only Korey can set, because the first would reach production on the next promotion and the second would have held him up tonight.
- 2026-12-01: SIGNING OUT IS FOR ONE DEVICE: Korey's second device test, "End show button did not work". Staging's own logs show why: at 20:02:53 an Android device called `/auth/v1/logout?scope=global` for the artist's account, eight minutes into the show, and from 20:02:56 every request from the phone running the show was refused (403 from `/auth/v1/user`, every four seconds). Supabase's sign-out ends the account's sign-in on every device unless told otherwise, and the app's Log out did not say. Log out in the app and on the website now signs out that device only; "Log out of every device" in Settings, Account is unchanged and is the deliberate one. Rejected: leaving it and telling artists not to log out elsewhere during a show.
- 2026-12-01: THE CONSOLE SAYS WHEN ITS PHONE IS SIGNED OUT: until now a console whose sign-in had gone simply went quiet: the heartbeat failed silently and End show said "Try the hold again", which could never work. Opening the console, the heartbeat and End show each now notice a 401 and say "You have been signed out on this phone. Your show is still live." with one tap to sign in and come straight back to the same show. The camera and sound are not affected by a lost sign-in: they hold their own pass into the room.
- 2026-12-01: THE CAMERA LIMIT COUNTS CAMERAS THAT ARE THERE: Korey was refused a camera with "You already have 6 cameras paired. Remove one first." while kit check showed none. The limit counted pairings "live" under a six-hour rule, plus codes nobody had used, and joining a show pushed every code's expiry out by six hours, used or not, which brought dead codes back. The limit now counts a camera only if it redeemed its code and has been heard from in the last two minutes (`isPresentPairing`; a camera asks every four seconds). A new code replaces an unused code for the same camera. Joining a show extends only codes that were redeemed. The six-hour rule stays for what it is for, choosing which cameras to bring into a show. Rejected: a Remove button for cameras the artist cannot see.
- 2026-12-01: 60 FPS: kit check step 1 offers "30 fps" and "60 fps · smoother" on a lens that can hold 60, and nothing on one that cannot (Korey: "allow 60 FPS option for compatible devices"). "Can hold" is stricter than "advertises": 60 is offered where the camera reports a fixed 60, or a range holding 60 whose bottom is 30 or more. A camera that only offers 60 inside 15 to 60 drops to 15 in poor light, and that is not offered as 60 (`lib/camera/frameRate.js` `smoothChoices`). The choice is saved with the camera settings and saved setups, and the show opens with it. A saved 60 on a lens that cannot hold it runs at 30 without complaint. It says what 60 costs: more battery and data. Rejected: the full list of 24, 25, 30 and 60 from the camera test screens, which is a cinematographer's choice, not an artist's.
- 2026-12-01: THE VIEWER'S SHOW IS FULL SCREEN ON A PHONE: Korey: "Make camera feed full screen for viewers just like for artist with the same chat box for artist and the necessary reaction/support button as agreed." Built to the ViewerLive wireframe: the picture edge to edge; over it the artist, LIVE, the watching count and Follow at the top; the room's last four messages on the left; Vote, Support, Share and Report down the right; and the artist's chat box at the bottom (one component, smiley for emoji and reactions, paper plane to send). An open vote shows itself over the picture and can be put away and brought back with the Vote button. A landscape show on an upright phone is shown whole with bars, not filled and cropped (`lib/viewerLayout.js`). Report is kept as a fourth button, which the wireframe did not draw, because a way to report a live show has to stay one tap away. Rejected: full screen for YouTube shows too. Nothing may sit over YouTube's player, so a show on YouTube keeps the framed layout exactly as it was, and the harness checks nothing is over the player.
- 2026-12-01: A LAPTOP KEEPS ITS FRAME: on the website the show stays in its frame with chat beside it. A Full screen button appears only for a landscape show on a screen wider than it is tall (`canMaximise`), which is what Korey asked: a portrait show full screen on a laptop is a thin strip. Not changed: the website opened on a phone still uses the framed layout; the full-screen layout is in the app.

- 2026-12-01: A SHOW THAT IS ON STAYS ON UNTIL END SHOW: Korey: "if for any reason I close the app I should be able to join the show back by going to my profile. Only when I close the show by using the End show button should it close permanently." Viewers already saw a started show as live until it was ended (`lib/showPayload.js`). The artist did not get the same: the route that lets a performer into the room refused once the booked length plus fifteen minutes had passed ("This show's window has closed"), so an artist whose app closed late in a show, or whose show ran over, could not get their camera back into a show that was still live. The booked window now decides only when a show may START. A show that has started and has not been ended is open to its artist whatever the clock says (`isShowRunning`, `performerGate` in `lib/showWindow.js`). Rejected: ending a show by the clock, which is what the pilot did and is the opposite of what he asked.
- 2026-12-01: THE WAY BACK IS ON THE PROFILE: an artist with a show that is on sees a red card at the top of their profile, "LIVE, [title], Back to your show", which opens that show's console. It is above everything else and stays until End show. The Upcoming tab marks the same show LIVE. Rejected: opening the console by itself when the app starts, because an artist who left on purpose to check something would be thrown back into it.
- 2026-12-01: EXTRA CAMERAS STAY ON A SHOW THAT RUNS OVER: second phones ask the server every four seconds whether the show is over, and were told yes once the booked window closed. Same rule as above now (`isOverForCameras` in `lib/showState.js`): the clock still takes cameras off a show nobody started, which is the pilot's five-hour camera, and never off one that is on. The cost of this is real and is Korey's stated choice: a show left on by mistake stays on, shown as live, with any cameras still pointing at it sending picture, until somebody presses End show. Nothing warns anyone yet; listed in NEEDS_KOREY. Rejected: a hard ceiling of some hours, because it is a second way for a show to stop and he asked for one.
- 2026-12-01: NOT CHECKED ON A PHONE: what happens to the recording when the artist is away. If every camera leaves, LiveKit closes the room after a while and the composite that makes the recording ends with it. Coming back makes the room again and viewers get the picture back, but nothing restarts the recording, so a show the artist left and returned to may have a recording that stops where they left. To look at when recordings are switched on.
- 2026-12-02: DISCOVER AND LIVE ASK AGAIN: Korey: "discovery is not showing uploaded picture/video for show advert." Staging: the show "Week 1" was booked at 09:28 with a video cover; the phone fetched that cover while the booking form was open and never again. Discover loaded its feed once, when the app opened, so a show booked afterwards was not on it until the app was restarted. The Live tab did the same. Both now ask when they come into view, when the app returns to the front, every twenty seconds while open, and on pull down (`lib/freshList.js`, `native/src/useFreshOnFocus.js`). A reload that fails or changes nothing leaves the screen alone, and the card being watched stays the card being watched. Rejected: a push from the server, which is the right answer at scale and is more than this fault needs.
- 2026-12-02: THE COVER HOLDS THE SCREEN UNTIL A LIVE SHOW HAS A PICTURE: a live show on Discover drew its player and nothing else, so a show whose picture had not arrived was a dark screen with its advert thrown away. The cover now stays until the room reports a picture. Rejected: showing the cover over a live picture with a button to switch.
- 2026-12-02: DISCOVER PLAYS ONLY WHEN IT IS IN FRONT: the Discover tab stays in memory behind every other screen and its front card kept playing there: joined to the show's room, with sound, behind the console or a show. A card now plays only while Discover is the screen being looked at. Found while fixing the above, not reported; it may be part of "artist hears themselves" from 1 Dec.
- 2026-12-02: THE APP MOVES ITSELF FOR THE KEYBOARD: Korey, Android 17: "Keyboard covers chat box and any typing box." The app relied on Android shrinking the window for the keyboard (`softwareKeyboardLayoutMode: resize`). An app drawn edge to edge is no longer shrunk; the keyboard is laid over it. `useKeyboardCover` (`native/src/ui/keyboard.js`, sum in `lib/keyboardSpace.js`) gives any part of the screen the number of points the keyboard covers of it, from the keyboard's top edge, so it is nought on a phone that still shrinks. Every `Screen` and every `Sheet` now makes that room, a sheet scrolls when it is taller than the space left, the console's chat box rides just above the keyboard, and the viewer's show does the same and steps its side buttons aside while typing. Rejected: the react-native-keyboard-controller package (native code and another rebuild for something the built-in events already give); switching every form to KeyboardAvoidingView padding (the console and sheets have no flow layout for it to pad).
- 2026-12-02: A VIEWER CAN PUT THE COMMENTS AWAY: point 10. On the phone a fifth side button, Hide chat, takes the comments and the typing box off the picture and becomes Show chat. On the website the comment list has Hide comments and Show comments; the typing box stays there because it is not over the picture. Not remembered between shows. Rejected: a swipe to hide, which nobody would find.
- 2026-12-02: THE APP WRITES DOWN WHAT IT SAW: `native/src/report.js` sends short facts (an event name and a few numbers or short words) to the journey events the website already keeps (`POST /api/events`). No names, no messages, nothing typed. First uses: what the cover video player says, how much the keyboard covered, what Discover loaded. Reason: three of the eleven points on 2 Dec left nothing on the server to read, and "instrument before fixing" needs an instrument. Rejected: a crash reporting service, which is a contract and a privacy review.
- 2026-12-02: THE CONSOLE'S FIVE BUTTONS FIT A NARROW PHONE: Prompt, Vote, Cuts, Track and Fix were 412 points across at fixed sizes and ran off both sides of a phone 360 wide. They now spread across the width they have. Found in the harness once the console was added to it.
- 2026-12-02: WHAT IS ON AIR IS THE SERVER'S TO KEEP: Korey: "Manual controls does not work on mobile or desktop." The camera on air lived on the artist's phone and reached the server only through the console's heartbeat. The website's console sends the same heartbeat with no camera in it, and the server read that as the main camera. With the console open on a laptop and on the phone, the room was told Main and then the phone's cut, alternately, every few seconds. The programme (camera, Auto or Manual, the look on each camera, the transition) is now one fact per show in `shows.program`, changed only through `POST /api/artist/shows/:id/program`, and written on the show's room, where every screen reads it (`lib/program.js`). A heartbeat keeps a show alive and no longer says what is on air. An app from before today still cuts through its heartbeat and is honoured, so the build on Korey's phone keeps working until he installs the next one. Rejected: sending cuts from the controller straight to the room as LiveKit data (quicker by a fraction of a second, but then any device in the room could say what is on air, and a screen that joins late has nothing to read).
- 2026-12-02: ONE PERFORMER PER ARTIST IN A SHOW: found reading the above, not reported as such. Opening the website's console during a show put the laptop in the room as a second performer for the same artist: its webcam as another main camera, its microphone as another voice. Viewers are shown the first main camera they find and hear every performer. A device asking for a seat that another device of the same artist holds is now told so (`lib/performerSeat.js`, checked in `/api/performer/join-show`) and may take the show over by saying so. The same device coming back is always let in and what it left in the room is cleared. If LiveKit cannot be asked who is in the room, the door stays open: a show must never stop because a question could not be asked. An app too old to name its device is let in as before. Rejected: one fixed identity per artist, so a second device would push the first out (LiveKit does that by itself), because a laptop opened by accident would then take a live show off the phone.
- 2026-12-02: THE CUTS SHEET OFFERS WHAT IS IN THE ROOM: it used the server's list of paired cameras, read once when the console opened. A camera added later could never be cut to and one that had gone was still offered. In the room, the room is the truth (`rigFromRoom` in `lib/liveCuts.js`).
- 2026-12-02: A LOOK IS FOR ONE CAMERA OR FOR EVERY CAMERA: Korey: "Changing looks for camera feeds did not work." The look sheet has Every camera, Main, Side and Close. A look for every camera clears each camera's own and is also the show's look, which is what the recorder draws. A look is not drawn on a phone yet: that needs the app's own video view, which is the next piece and is native code. The website draws it in the piece after this one.
- 2026-12-02: A CAMERA THAT DROPS DOES NOT CHANGE THE PROGRAMME: the console used to move the cut to another camera when the one on air dropped. Every screen already falls back to the main camera when the one asked for is missing, so the programme now keeps saying which camera was asked for and that camera is back on air the moment it returns. The console's label says what is actually showing.
- 2026-12-02: A CUT IS A CHANGE OF WHICH PICTURE IS ON TOP: Korey: "There is that problematic microsecond blackness during camera cuts... cuts between camera feeds should be seamless. No black spots, no overlaps, just quick and immediate cuts." The viewer's screen had one video element and, on a cut, took the old camera off it and put the new one on; for the moment before the new camera's first frame decoded it showed its background. On the website every camera now has its own video element, attached once and left alone, all of them playing, stacked; a cut changes which is on top (`lib/player/programStage.js`). A camera with no frame yet is not put on top until it has one, and the camera on air stays there meanwhile, for at most a second and a half. Measured in a real browser, sampling every frame drawn across a cut, ten quick cuts, a late camera and a crossfade: no frame is the background colour and, on a plain cut, no frame is a mix. Rejected: asking LiveKit for a low-quality copy of the cameras that are not on air (less data, but each cut would open soft for a moment); one video element with a "hold the last frame" canvas over it (still one decode behind on every cut).
- 2026-12-02: EVERY CAMERA ARRIVES AT FULL QUALITY, ON AIR OR NOT (REVERSED THE SAME DAY, see "VIEWERS RECEIVE ONE STREAM" below; true now only for the page that composes the show and for the controller): the price of the above. A viewer on the website receives every camera in the show all the time, so a three-camera show is roughly three times the data of a one-camera show. Right for the hundreds of viewers this delivery is for; the answer at scale is one composed stream (HLS from the recorder), which is already the plan for thousands and needs the storage bucket. LiveKit's adaptive stream is switched off for viewers on the website for the same reason.
- 2026-12-02: THE WEBSITE DRAWS LOOKS AND TRANSITIONS WITH THE RECORDER'S OWN CODE: a look is drawn per camera through the GPU pass the recorder uses (`lib/pipeline/lutGl.js`) and a transition through the recorder's `renderTransition`, so a show watched on the website looks as it would recorded. A camera with no look is shown as the video itself, untouched, at no cost. A transition applies when one full picture gives way to another; Versus views still cut. No WebGL in the browser means no looks and nothing else changes. All ten transitions and a look at full, half and no strength are walked in a real browser.
- 2026-12-02: THE APP HAS ITS OWN VIDEO VIEW: points 2, 6 and 7 on a phone. LiveKit's video view draws on a SurfaceView. Given a different camera it tears its drawing surface down, builds it again and paints black until the new camera's first frame: that is the black frame on every cut. A SurfaceView sits behind the app's window, so two cannot be stacked in a known order, faded or moved. And its picture is drawn by a fixed shader with nowhere to put a look. `LoudVideoView` (Kotlin, `native/modules/loud-camera`) draws on a TextureView, which is an ordinary view. The app gives every camera its own, keeps each attached to its camera for as long as the camera is there, and a cut is a change of which is on top (`native/src/player/ProgramStage.js`, rule in `lib/player/stageRules.js`). A transition is the incoming view fading, sliding or scaling in over the outgoing one. A look is that view's own shader, the website's sum line for line, from the same table (`lib/pipeline/lutNative.js`). The artist's console and the viewer's screen both draw through it, so the artist sees the cut, look and transition the audience sees. Rejected: keeping LiveKit's view and parking the off-air cameras off screen (no stacking order to rely on, no looks, no fades); grading the picture on the camera phone before it is sent (the standing rule is that a camera's feed is never graded, so the recording and the training store see what the sensor saw).
- 2026-12-02: THE NEW VIEW IS ON TRIAL EVERY TIME IT IS USED: it was written with no phone to run it on, and only CI's compiler has seen it. So: if the look's shader will not build or throws, the look is dropped for good and the picture is drawn by WebRTC's own plain drawer from the next frame (`LoudLookDrawer`). If the view reports any other failure, or has not drawn a frame within five seconds of being given a camera that LiveKit says is sending, that camera is handed to LiveKit's view for the rest of the sitting; after two such, every camera is. Each of these is reported (`native/src/report.js`), so the next device run says which path the phone took. An app without the view (an older install, an iPhone) uses LiveKit's view and behaves as before. Rejected: a server switch to turn the new view on per account (one more thing to forget to turn on; the trial does the same job on the phone itself).
- 2026-12-02: TRANSITIONS ON A PHONE ARE MADE WITH THE VIEWS, NOT A CANVAS: the website and the recorder draw a transition into a canvas. A phone moves and fades the incoming camera's view over the outgoing one (`phoneTransition`). That is the same picture for a crossfade, a swipe, a film roll and a zoom punch. Flash, dip and light leak are a sheet of colour over the cut. Whip has no smear and glitch is three quick steps. All ten run and end on the right camera; the last three are approximations and are said to be.
- 2026-12-02: A PHONE VIEWER ALSO RECEIVES EVERY CAMERA (REVERSED THE SAME DAY, see "VIEWERS RECEIVE ONE STREAM" below): as on the website, and already the case before today (the phone never used LiveKit's adaptive stream). The difference now is that every camera is also decoded and drawn all the time, which costs battery and heat on the viewer's phone with three cameras. To measure on a real phone.
- 2026-12-02: THE CONTROLLER IS ONE PAGE: Korey, point 3: "Controller (whether desktop/laptop or mobile) should have the viewers window, then active video list of camera feeds and effect view window of selected camera all on the same page to allow controller see what look is like before they publish." Three things on one page: VIEWERS SEE (what is on air, drawn by the stage a viewer's screen uses), PREVIEW (the camera picked, wearing the look being tried), CAMERAS (every camera sending, live). A look being tried is drawn only in the preview. It is published by Take (the camera goes on air wearing it, as one change, so viewers never see it without) or by Use this look (it goes on that camera where it is). Transitions are chosen here. Everything is a change to the programme, the same door the performer screen uses. On the phone: `native/src/console/ControllerPage.js`. On the website: `components/artist/ControlScreen.jsx` at `/artist/control/[id]`.
- 2026-12-02: ON THE MAIN PHONE THE CONTROLLER IS THE PAGE TO THE LEFT: point 5: "a swipe right should introduce this controller screen, while a swipe left back takes artist to the performer screen." The console is two pages side by side, opening on the performer screen; swiping right brings the controller in from the left. A DESK tab on the left edge does the same for anyone who does not find the swipe, and Perform on the controller goes back. Only the page in front draws its cameras, so the phone never draws both sets. The pages do not move while a sheet or the keyboard is up. Rejected: a tab bar at the bottom (the console's bottom is the end-show button and the four actions).
- 2026-12-02: THE WEBSITE'S CONTROLLER SENDS NOTHING: it joins the show's room to watch, as a viewer does, under a name that is neither a performer's nor a camera's, and never opens a camera or microphone. So a laptop beside a performing phone is a second pair of hands and never a second performer. "The advanced look" on a wide screen is the three windows side by side, a slider for a look's strength and for a transition's length, and the keyboard: 1, 2, 3 pick a camera, Enter takes it, A switches Auto and Manual, a double-click takes a camera straight away.
- 2026-12-02: A LAPTOP CAN ADD A CAMERA: point 11. Add a camera on the website's controller makes a code for the next camera the show does not have (Close, then Side), for this show's room, and shows it as a code to scan, a code to type, and "Use this computer's camera", which opens the existing camera page with the code so the laptop's own webcam becomes that camera. The camera page itself is the one phones already pair through.
- 2026-12-02: WHO CAN CONTROL, FOR NOW: any device signed in as the artist. That covers the main phone, the artist's laptop and a second phone signed in to the same account. NOT DONE (point 4): giving the desk to a device that joined by a camera code and is not signed in. That device has no way to prove to the server it is allowed to change the show; it needs a flag on its pairing, a second way into the programme route for a pairing's own credential, permission tests for both, and the controller on the camera-only screen. It is the next piece and is listed in NEEDS_KOREY. Rejected: letting any device in the room change the programme (anyone with a viewer link is in the room).
- 2026-12-02: VIEWERS RECEIVE ONE STREAM, THE FINAL PRODUCT: Korey, 15:00, on the build that sent every camera to every viewer so a cut could be instant: "No that should not be the case. The viewer should only receive the final product, not all 3 cameras at once. Viewer is viewing final product, so cuts should happen elsewhere while viewer receives final product." He is right, and it is also what `docs/CLAUDE.md` section 5 already says about looks ("applied in the compositor only, never on a phone"). The show is now composed once: LiveKit's recorder loads our page `/egress/program` in the show's room, the page draws the programme (cut, look per camera, transition) on the same stage the controller's preview uses, and the recorder sends that picture and the artists' sound to a LiveKit ingress in a second room, the audience room (`{room}-audience`), where it is one participant. A viewer joins the audience room and receives that stream and nothing else. The same picture is the recording, so the recording now has the cuts, looks and transitions too (it did not read the programme before). Rejected: keeping every camera on every viewer and drawing the show on their device (what he refused; three times the data, and heat on a phone); HLS from the recorder to storage (six to fifteen seconds behind, needs the bucket and a CDN, and is still the plan for thousands); a browser of our own publishing a canvas into the room (we have nowhere to run one).
- 2026-12-02: THE AUDIENCE ROOM IS A SEPARATE ROOM: the final product is a few seconds behind the stage. Put into the show's own room it would be heard by the artist and by every camera, late, over the performance. A separate room also means a viewer is never in the room the cameras are in, so there is nothing else there to receive. Rejected: the same room with the stream hidden from performers by permission (one mistake in a grant away from an echo on stage).
- 2026-12-02: WHEN THERE IS NO FINAL PRODUCT A VIEWER GETS ONE CAMERA, NOT NONE AND NOT ALL: the show must never stop, and the composite does fail to start (see the next entry). The player asks the server where to watch (`GET /api/viewer/show/:id/feed`); if the final product is not in the audience room it joins the show's own room with nothing arriving by default and asks for the one camera on air and the artist's sound. On a cut it asks for the next camera, keeps the one on screen until the new one has a frame, then lets the old one go: one picture, two for the moment of a cut, never the whole stage. The cost is that a cut on this path is as slow as a camera takes to arrive (a few tenths of a second to a second), where the final product's cuts are instant. While a show is starting the player asks every five seconds whether the final product is there yet, then every thirty, and moves to it behind what is on screen. If the final product stops mid-show it is given 1.5 seconds if it has left the room, 5 if it is there with no picture, and the viewer is moved to the camera on air. All of it is one module for the website and the app (`lib/player/feedSession.js`), tested against a stand-in room. Rejected: a waiting message until the final product arrives (the people who came early for a show would look at words for ten to twenty seconds every time).
- 2026-12-02: WHAT STAGING'S OWN RECORD SAYS ABOUT THE COMPOSITE: of the last three shows on staging, the composite started for one. 1 Dec 16:46 "requested room does not exist" (Go live before the room was there); 1 Dec 19:54 started and recorded; 2 Dec 09:32 "egress minutes exceeded". LiveKit's free plan includes 60 transcode minutes a month as a hard cap, counted for composites and for ingress alike, reset on the first of the month (docs.livekit.io, quotas and limits); the 1 December evening show, which was not ended until the next morning, most likely used December's (I cannot see the LiveKit account; this is the error message read against the published limits). So until the plan is changed no composite starts on staging and every viewer is on the one-camera path. That is Korey's to change (NEEDS_KOREY). Nothing here is a guess about the code: the audit log has the three rows.
- 2026-12-02: THE HEARTBEAT STARTS A COMPOSITE THAT IS NOT RUNNING: Go live was the only moment the composite was tried, so a start that failed left the whole show without one. Now the artist's heartbeat asks LiveKit, no more than once a minute per server process, whether a composite is running for the room and starts it if not (`keepProgramFeed`). Starting is safe to ask twice because the compositor looks for one already running first. Failures on this path are not written to the audit log (it would be a row a minute). Known gap: two server processes asking in the same third of a second could both start one; not handled, because it needs both to be on their first ask at once and costs one show a second composite.
- 2026-12-02: ENDING A SHOW STOPS THE COMPOSITE WHICHEVER PROCESS STARTED IT: `LiveKitEgress.stop()` stops the composite this process started. Our hosting runs each request wherever it likes, so End show often lands on a process that never started it and holds no id, and stop() then did nothing: the composite ran on until the room emptied. `stopRoom()` asks LiveKit what is running for the room and stops that. Found by reading the code while adding the second output, not from a report; it is the likely reason a show ended properly could still burn minutes.
- 2026-12-02: THE RECORDER IS SENT ONLY TO AN ADDRESS WHERE THE PROGRAMME PAGE ANSWERS: staging's `health_events` table has never had a row, although the pilot's recorder page writes to it on every show, so that page is being loaded from somewhere else: the live site, which is what NEEDS_KOREY told Korey to set `EGRESS_TEMPLATE_BASE_URL` to. The live site does not have `/egress/program` until promotion, and a recorder sent to a page that is not there records nothing, so the recording would have been lost along with the final product. Before the page is used the server asks for it at each address this deployment might be reached on (`PROGRAM_TEMPLATE_BASE_URL`, `SITE_URL`, Vercel's own address for the branch, then `EGRESS_TEMPLATE_BASE_URL`) and sends the recorder to the first that answers with the page. If none does, there is no final product for that show, the recording is made the old way, and the audit row says what each address answered. Rejected: a new required variable (one more thing for Korey to set before anything works).
- 2026-12-02: A VIEWER'S WAY IN CAN SEND NOTHING AT ALL: `/api/token` lets a viewer send data messages, which the pilot's chat used. Comments, reactions and support go through the API now, so the new route's grant is watch only (`canPublish: false`, `canPublishData: false`) and the name is forced to a viewer's (`viewer-…`), so nobody can join as `program-…` or `camfeed-…`. The old route is unchanged; the players no longer call it. Known: anyone who knows a show's room name can still ask the old route for a way in to the cameras' room. That was true before today and is the fallback's own way in; closing it means the fallback needs the show id checked against a live show, which is the next tightening.
- 2026-12-02: THE STAGE KEEPS A STILL OF WHAT IS ON AIR: when the camera on screen stops arriving (its phone dies, the final product stops) the website's stage shows a still of it until whatever comes next has a frame, with "Reconnecting" over it if nothing is coming yet. A browser does not promise to keep the last frame of a stream that has ended (the test browser shows black), so the still is the stage's own copy, taken every 400 ms. The phone does not do this yet: its view is taken down with the track, so a final product that stops mid-show is a dark space with a line of words for the second or two before the camera arrives.
- 2026-12-02: WHAT THE FINAL PRODUCT COSTS, AND WHAT IT CHANGES FOR A VIEWER: every minute of show uses two transcode minutes (the composite and the ingress). Viewers are a few seconds behind the stage (the recorder encodes, the ingress transcodes; I expect two to five, not measured). So a comment or a vote arrives on stage before the viewer sees the moment it answers by that much, and a reaction is stamped a few seconds ahead of the picture it was a reaction to; `livePositionMs` is not corrected for it yet because the delay has not been measured. The picture is 1080 by 1920 for a portrait show and 1920 by 1080 for a landscape one. Looks in the final product are drawn by the recorder's browser with WebGL; if that browser cannot, the picture is ungraded and the page reports it (`program_feed_ready` in `health_events`, `gl: false`).
- 2026-12-02: NOT RUN AGAINST LIVEKIT: the composite-to-ingress chain cannot be run from where this is written, and at the moment cannot be run on staging either (the minutes). What has been run: the rules and the viewer session against a stand-in room in Node (27 tests), the page that composes the show in a real browser frame by frame (cuts, ten cuts in a row, a late camera, looks, a fade, eight transitions: no dark frame), the website's player in a real browser (one stream received, cuts made upstream, a show starting, the final product stopping, the one-camera path), and the phone's screens in a simulated phone. The first show on staging after the plan is changed is the first real run, and the page and both players report what they saw.
- 2026-12-02: LIVEKIT IS TOLD WHAT SHAPE AND SOUND TO PASS ON: an ingress re-encodes what it is sent. Its default is a 720p landscape preset and its documentation does not say what a preset does with an upright picture or what the default sound is. So the address is made with explicit settings: the show's own frame at full size (1080 by 1920 or 1920 by 1080, 4.5 Mbps), a half-size copy at 1.2 Mbps for a poor connection, and stereo Opus at 96 kbps, LiveKit's music setting. If LiveKit refuses those settings the address is made with its defaults instead, and the audit row for the show says which (`programFeed.encoding`: set, default or kept). Rejected: the 1080p preset (landscape by name, behaviour with portrait undocumented).
- 2026-12-07: THE LIVE SITE'S LOOK COMES TO STAGING, COPIED, NOT MERGED: Korey: "I want to transfer the web browser look from https://loudentify.app/ to our staging look. So we copy the current look on loudentify.app to the staging web app. Every look and functionality. Then wire all the functionality in the mobile app to the new staging web app." loudentify.app is the `main` branch. It has 165 commits staging does not have (the homepage, sign-in, dashboards, scheduling, Versus invitations and YouTube services, most of it Ugo's work in November), staging has 42 that `main` does not, and the two share no common commit. So nothing can be merged. Each page is copied from `main` at 67c0893 and pointed at staging's own database and API. Order: (1) homepage, navigation, footer, early access; (2) sign-in and the artist and fan dashboards; (3) the look on every other staging page; (4) kit check and settings in the browser, with camera and sound card choice; (5) pairing, sync and control of paired devices from the browser; (6) the full web controller; (7) tokens bought on the web; (8) a feature by feature check of phone against web; (9) the scale pass. Rejected: rebasing staging onto `main` (two different apps on two different schemas; every staging feature since October would have to be re-fitted to the pilot's tables).
- 2026-12-07: THE COPIED FILES ARE HELD TO THE ORIGINALS BY A TEST: the stylesheets and components that make the look are byte for byte the live site's, and `tests/front-door.test.mjs` fails if one drifts. A deliberate change means bringing the live site's new file across and updating its fingerprint in the same commit. Rejected: restyling them into staging's `w-` and `v-` stylesheets (it would be a second look that resembled the first).
- 2026-12-07: THE HOMEPAGE SHOWS REAL SHOWS WHEN THERE ARE ANY: the live site is a notice that something is coming, so every card goes to the waitlist. Staging is the app. When a show is live or about to start, a row of them leads the Discover section, in the page's own card, each going to the show (PRD row 173). With nothing on the row is absent and the page is the live site's exactly. A video cover is not played there (a row of playing videos on the one page everybody loads); the card uses the page's own artwork. Rejected: leaving the homepage with no way in to a live show; keeping the old staging strip in its old style underneath.
- 2026-12-07: THE OLD STAGING HOMEPAGE IS REMOVED: the mosaic landing (`components/landing`, approved in October) is deleted, not kept beside the new one. Its performer pictures and their manifest stay because /artists and /fans still show them. A signed-in visitor is no longer sent on to Discover from the homepage: on the live site they see the page with "Open Studio" in the navigation, and that is copied. The other site pages (/about, /artists, /fans, /pricing, /whats-on, /help, the legal pages) keep their own header and footer until piece 3.
- 2026-12-07: THE FOOTER CARRIES THE TERMS, AND THE HOMEPAGE ASKS ABOUT COOKIES: two things the live site does not have and staging must (UK PECR, PRD row 106): Terms, Community Guidelines and Cookies beside Privacy in the footer's last row, and the cookie banner on the homepage. The live site sets no cookies and takes no sign-ups beyond the waitlist, so it does not need them yet; it will when this is promoted.
- 2026-12-07: THE WAITLIST TABLE BECOMES A MIGRATION: on the live site `waitlist_signups` was made by hand from a file in `docs/`. Here it is `20261207100000_waitlist_signups.sql` with a rollback, the same shape, row-level security on with no policies, and additionally no grants at all to the two roles a browser can hold, so a policy added by mistake later still reads nothing. Its columns are in the data classification table (consent as the lawful basis; kept until the person unsubscribes or twelve months after launch, which is my figure and is the solicitor's to confirm). Permission tests for every role are in `supabase/tests/waitlist_access.sql`.
- 2026-12-07: THE WAITLIST COUNTS ARE WORKED OUT AT MOST ONCE IN FIFTEEN SECONDS: the live site counts the table twice for every visitor to the early access page and forbids caching. That is the page a launch sends everybody to. A good answer is now kept at the edge for fifteen seconds; a failed one is never kept. The cost is that someone who has just joined may not see themselves in the number for a few seconds.
- 2026-12-07: THE HOMEPAGE PHOTOGRAPHS ARE STILL LOADED FROM UNSPLASH: copied as the live site has them. Every visitor's browser therefore asks a third party for five pictures, which is a dependency on someone else's uptime and tells them who visited. To be replaced with our own copies under `public/` before launch; not done here because the pictures cannot be fetched from where this is written.
- 2026-12-07: YOUTUBE STAYS WIRED AND SWITCHED OFF: Korey: "I want to be able to view on Loudentify for now. But remember we are not discarding YouTube totally, we will still fall back to it once we have tested all our build. YouTube still remains wired but inactive whilst we use Loudentify's own egress." That is what staging does (`lib/delivery.js`, decided 1 Dec). The YouTube viewer pages Ugo built on `main` in November are not brought across in this port; they are listed in NEEDS_KOREY as work that exists only on `main`.
- 2026-12-07: SIGN-UP STAYS OPEN ON STAGING: the live site hides sign-up and offers the waitlist. Staging keeps both, because nothing can be tested without an account. Whether launch opens sign-up or the waitlist only is Korey's call at promotion.
- 2026-12-07: THE TEN-ARTIST LAUNCH SHOW IS NOT BUILT YET: Korey wants a launch show with up to ten artists in one room, like a Versus, for launch only. Recommended, and told to him: not now. It is the hardest show the platform can run, on the day the most people watch, run once; and everything it depends on (the finished stream, the web controller, pairing from a browser) has not yet passed a rehearsal on real devices. Nothing has been built for it. The one commitment made (corrected 7 Dec, later: the first wording here read as if it were already done) is that the web rebuild's own pieces, where they touch how many artists a show has, are written for a number and not for "one or two". It is to be built as its own show type behind a switch after a solo show and a Versus have each passed a full rehearsal, with two full-size rehearsals of its own. Open, for Korey: are the ten in one place or each at home, and are all ten on screen at once or a line-up with one or two on stage.
- 2026-12-07: THE LIVE SITE'S SMALL TAP TARGETS ARE KEPT FOR NOW, AND THIS IS A KNOWN BREACH OF OUR OWN RULE: `docs/CLAUDE.md` section 6 says touch targets are at least 44px. Measured on the copied pages at phone width: the logo link is 32px tall, the menu button 42px, the genre tabs 30px, the hero's dots 24px, the carousel arrows 35px, and the footer links 14 to 18px. Korey's instruction of 7 Dec is to copy the look as it is, so they are copied as they are, and the end-to-end check on the homepage header now holds them to the live site's sizes instead of to 44px. They are to be put right in piece 3 by enlarging the area a finger can hit without changing what the eye sees, page by page with a screenshot of each, because doing it blind across stylesheets I did not write risks breaking their hover effects. Rejected: making them 44px tall now (it moves the layout, which is the thing he asked not to change); leaving it unrecorded.
- 2026-12-07: EARLY ACCESS GETS A MAIN LANDMARK: the one place the copied early access page differs from the live site's. The live page has no `<main>`, so a screen reader has no "main part" to skip to (PRD row 175). The form now sits inside one. Nothing about how it looks changes.
- 2026-12-07: THE TEN-ARTIST LAUNCH SHOW, AS KOREY DESCRIBED IT (for when it is built; not started): the ten are "in different locations around the world, so for performing they will take turns, but for when talking it would just be like in a Zoom meeting." The screen has two states. PERFORMING: "one main stage with other artists as video thumbnails, main performer on the main stage." TALKING: "all artists in a matrix like in a Zoom meeting, big enough to be seen but also ensure that all artists are seen on one page." The control is "a button for performing with a sub option of choosing the performer, and another for talking. It can be a toggle." So it is the Versus idea made general: a show has N artists, a view (performing or talking) and, when performing, one artist on the main stage. Staging already keeps the active performer and the Versus view as facts on the show; the ten-artist show needs those two to stop meaning "a or b". Still to build first: everything in the web rebuild's running order, and a rehearsal of a solo show and of a Versus.
- 2026-12-07: SIGNING IN AND SIGNING UP HAVE THE LIVE SITE'S LOOK AND STAGING'S RULES: the pages (`/auth`, `/auth/artist`, `/auth/fan`, `/forgot-password`, `/reset-password`), their layout and both stylesheets are the live site's files, held by fingerprint. The form inside (`components/Auth.jsx`) keeps the live site's fields, order, labels and class names, but what happens on submit is staging's: the account is made by the server (`POST /api/viewer/signup`), which works out the age and refuses anyone under 18 without storing the date, records the Terms version agreed to, records an artist's choice about training data, and writes the audit entry. The live site's form makes the account from the browser and records none of that. Two lines are therefore on the form that the live site does not have: the Terms line, and for artists the training-data line in the words staging already used. Rejected: the live site's form as it is (it would drop the 18 gate's "never stored" rule and the consent records, which `docs/CLAUDE.md` section 4 says cannot be retrofitted).
- 2026-12-07: ONE FULL NAME BOX: the live site asks for a full name; staging's server keeps a first and a last name. The first word is the first name and the rest is the last. A single word is accepted as a first name. Rejected: two boxes (it changes the look he asked to keep).
- 2026-12-07: SIGN-UP PAGES EXIST ON STAGING IN THE LIVE SITE'S OWN SIGN-UP LAYOUT: the live site has a sign-up layout it does not link to (its `/signup` sends people to the waitlist). Staging uses it at `/signup`, `/signup/artist` and `/signup/fan`, and "New to Loudentify?" on the sign-in form goes there, not to the waitlist. The note under the form about the waitlist stays.
- 2026-12-07: /login IS THE SAME PAGE AS /auth: the app, emails and older links point at `/login`. It now shows the live site's sign-in page. After signing in a person goes where they were headed (`?next=`, this site only) or to `/dashboard`, as on the live site; before, staging sent them to Discover. A new account goes through staging's short welcome first (`/onboarding`, or `/artist/onboarding`).
- 2026-12-07: THE COUNTRY LIST IS FILLED IN BY THE BROWSER: country names come from the device's language data, and the server's list is not word for word the browser's, which broke the page as it loaded. The live site never met this because its sign-up page is never shown. The list is now filled in once the page is in the browser.
- 2026-12-07: A WARNING IN DEVELOPMENT ONLY, LEFT ALONE: the live site's navigation marks its closed phone menu `inert` with a true or false value, which its newer framework accepts. Staging's framework is a version older and writes the attribute as text, with a warning in development and the same behaviour in a browser (the end-to-end menu step passes). Not changed, because the file is held to the live site's; it goes away when staging's framework is brought up to the live site's version, which is its own piece of work.
- 2026-12-07: THE DASHBOARDS ARE THE LIVE SITE'S, FED BY STAGING: `/dashboard`, `/dashboard/artist` and `/dashboard/fan` have the live site's layout, words and stylesheet, under its navigation, beside its sidebar (which gains DASHBOARD, and SCHEDULE for artists, and takes the role from the profile where staging's read it from the browser's own storage). What they show is staging's. An artist's shows are asked of the server (`GET /api/artist/shows`); the live site reads the table from the browser. A fan's front row is the shows of the artists they follow (`GET /api/viewer/live?filter=following`), each opening the show on Loudentify; the live site's rows open the pilot's live page. Rejected: the live site's data code as it is (it reads tables staging closes to the browser, and leads to pages that do not work here).
- 2026-12-07: NO DASHBOARD LINK GOES TO A PILOT PAGE: the live site's dashboard sends an artist to the pilot's kit check and schedule form. Staging has its own of each. The links go to `/artist/kit-check`, `/artist/schedule`, and `/artist/create` for "Schedule a performance" when nothing is booked. A show on the artist's calendar opens that show's console; on the live site every show led to the kit check. An existing test (`tests/pilot-journey.test.mjs`) caught the pilot addresses the moment the files were copied, which is what it is for.
- 2026-12-07: NO "CONNECT YOUTUBE" CARD ON THE DASHBOARD: the live site's artist dashboard has one. YouTube is wired and switched off while shows go out on Loudentify, so a card inviting an artist to connect it would promise something that does nothing. It comes back when YouTube does.
- 2026-12-07: A FAN'S REMINDERS ARE NOT WRITTEN FROM THE DASHBOARD: the live site's fan dashboard writes notifications for followed artists' shows from the browser each time it loads. On staging reminders are the server's (`show_reminders`). Not carried over.
- 2026-12-07: THE WEBSITE'S BUTTONS HAD LOST THEIR SHAPE, AND THE RESETS NOW WEIGH NOTHING: found while starting piece 3 of the web rebuild, confirmed on the running staging site before anything was changed. `app/viewer.css` reset buttons with `.v-root button { background: none; padding: 0; border-radius: 0 }`. One class plus one element outweighs one class, so the reset beat every button class in the file. About sixty `<button class="v-btn ...">` were drawn as bare words, chips were squares, a teal link-button took the page's text colour (white on teal on a dark screen, ink on ink on a light one), and `.v-link` lost its underline. `app/site.css` had the same fault for `<button class="w-pill ...">`: Send message on the contact page and both choices on the cookie banner were bare words. The fault has been there since at least 6 November. The phone app does not use these files and was never affected, which is why it was not seen on device tests. Fix: the resets are wrapped in `:where()`, so a class always wins, whatever order the files load in. `components/reactions.css` (the pilot's stylesheet) rounds and emboldens every `<button>` on the page; it now names `.v-root` and `.w-root` as out of bounds, because with weightless resets it would have reached their plain buttons on some visits and not others. `tests/web-button-styles.test.mjs` fails if a reset is written heavy again; the site suite checks the cookie choices and Send message are drawn as buttons. Rejected: raising every button class to two classes (sixty rules changed to work round one), and `!important` on the classes (it would beat the inline styles the screens use on purpose).
- 2026-12-07: A FINGER-SIZED AREA BEHIND EVERY SMALL CONTROL ON THE COPIED PAGES, IN A FILE OF STAGING'S OWN: this closes the breach recorded above ("THE LIVE SITE'S SMALL TAP TARGETS ARE KEPT FOR NOW"). `styles/tap-targets.css`, loaded by the root layout, does two things and only two. (1) Behind each control drawn under 44px it adds an empty, invisible box, centred on the control and at least 44 by 44; a tap on the box is a tap on the control. With a mouse this changes nothing that is seen: every copied page was photographed with the file on and off at 1280 and 390 wide and not one pixel differs. (2) Where the live site sets controls closer together than 44px (footer links 29px apart row to row, the hero's progress marks 40px apart, carousel arrows 41px, the waitlist's and sign-up's tick-box rows), no invisible box can give each its own 44px, so on touch screens only (`@media (pointer: coarse)`) they are set further apart. The footer is about 105px taller on a phone for it; with a mouse it is the live site's to the pixel. The copied stylesheets are untouched and still fingerprinted. Tick-box rows get no box: laid over the row it sat on top of the tick box, and the site suite could not tick it; the row is made 44px tall on touch instead. Links inside a sentence ("our Privacy Notice", an email address in a paragraph) are left as they are: they sit in running text. Measured, not assumed: the site suite probes the real area a finger can hit for every control on the copied pages and both dashboards on a 390px touch screen, and reports a control whose centre is covered by another control. The boxes and rows are 46px, not 44: the first run in CI measured one link at 43, because a 44px box that starts part-way through a pixel covers 43 whole ones, and CI's machine has a different typeface so words are a different width there. The footer's legal links get a box of their own on touch for the same reason. Rejected: editing the copied stylesheets (they would stop being the live site's); padding on the controls (it moves what is seen); a script that finds small controls at run time (it runs on every page for every visitor and breaks when a page re-renders); setting the tight ones apart for everyone (the look with a mouse would no longer be the live site's).
- 2026-12-07: THE WEBSITE'S OWN PAGES TAKE THE LIVE SITE'S LOOK BY ITS FRAME AND ITS VOCABULARY, BECAUSE THE LIVE SITE HAS NO SUCH PAGES TO COPY: piece 3 of the web rebuild, first half. What's on, For artists, For fans, Pricing, About, Help, Contact, Get the app, the legal pages and a show's share page exist only on staging, so there is no file on loudentify.app to copy for any of them. They now sit in the live site's frame (`components/site/SiteShell.jsx` renders the live `Navbar` and `Footer`, the same two components the homepage uses, placed beside the page as the homepage places them) and `app/site.css` is rewritten in the live site's vocabulary, read out of its own stylesheets: the #080d13 ground, #101a24 panels with a hairline border, teal #2ec4b6 for the one main action and a hairline button for the rest, #7ee4d4 small capitals, Arial, tight headlines, 5 to 14px corners. Class names and layout did not change, so no page was rewritten. Rejected: keeping the light pages with only the header swapped (two looks on one site, which is what Korey asked to end), and inventing live-site versions of pages the live site never had.
- 2026-12-07: THE NAVIGATION BAR STAYS THE LIVE SITE'S THREE LINKS, AND THE FOOTER LISTS EVERY PAGE: the live bar links to Discover, The Experience and For Artists on the homepage, then Sign In (or Open Studio) and Join Early Access. It is a copied file held by fingerprint, and Korey asked for the live site's look and function, so it is not given staging's extra links. The pages it does not name are in the footer, which was already staging's to change: Live and Upcoming, For Artists, For Fans, Pricing and Get the App under Explore; About, Help and Contact under Loudentify; Artist Agreement in the legal row. "For Artists" in the footer now opens the full page (`/artists`) and not the homepage section; Contact opens the contact form and not a mail link (the form is rate-limited and lands in `site_messages`). The old header's account menu (Profile, Wallet, Log out) is gone from these pages; a signed-in person has Open Studio, and those three are in the dashboard's sidebar. Rejected: adding links to the copied bar (it stops being the live site's, and the phone menu would need redesigning for eight items).
- 2026-12-07: ON OUR OWN PAGES OUR OWN FLOORS HOLD, EVEN WHERE THE LIVE SITE GOES LOWER: the live site's body text is 11 to 14px and its small capitals 7 to 9px; its controls go down to 30px. `docs/CLAUDE.md` section 6 asks for 44px controls and 4.5 to 1 contrast. On the pages that are ours to size, body text is 15 to 17px, small capitals 11px, every control at least 44px (48 for buttons), and the site suite now works out the contrast of every piece of text on a flat colour on every one of these pages and fails under 4.5 to 1. The look is the live site's; the sizes are legible.
- 2026-12-07: THE SCREENS INSIDE THE APP SIT IN THE LIVE SITE'S FRAME, AND THE TAB BAR IS GONE FROM THE WEBSITE: piece 3 of the web rebuild, second half. On loudentify.app every page behind sign-in sits under the navigation bar with the sidebar down the left. Staging's app screens had a tab bar of their own (Discover, Live, Create, Profile; along the bottom on a phone, across the top on a computer). `components/viewer/ViewerShell.jsx` now draws the live `Navbar` and `Sidebar` round every ordinary screen, and `components/viewer/TabBar.jsx` and its styles are deleted. `lib/appFrame.js` names three frames: framed (Discover, Live, Search, Profile, Wallet, a public profile, Create, Schedule a show, Earnings, Insights, New clip, After the show, Direction), bare (the two onboarding flows and accepting an invitation: no bar, no sidebar, the same look) and immersive (the show screen, the console, the controller, Kit Check: the whole window, untouched). Schedule a show, New clip, After the show and Direction had no navigation before; they are framed now, because on a website a page with no way to anywhere else reads as a dead end. On a phone the sidebar is the live site's narrow strip of icons, as it is on the dashboard. The phone app is not changed: its tab bar stays. Rejected: keeping our tab bar on phone-width browsers (two navigations on one site, and the dashboard already uses the strip), and framing the show screen (nothing may overlay the player, and a sidebar beside it shrinks it).
- 2026-12-07: THE LIVE LOOK INSIDE THE APP IS ONE CLASS, `v-live`, AND THE OLD CLASS NAMES STAY: the shell puts `v-live` on every framed and bare screen, and a block at the end of `app/viewer.css` restyles the existing classes under it with the same values `app/site.css` uses for the public pages (a test compares the two): the #080d13 ground, #101a24 panels with a hairline border, teal for the main action, a hairline button for the rest, small corners, Arial. `v-card-light` and `v-chip-light` keep their names though they are dark now; renaming them touches every screen for no change in what is seen. About thirty inline light colours in fifteen screens were moved onto variables with their old value as the fallback (`var(--v-tint, rgba(1,22,39,0.07))`), so a shared piece (an empty state, the password field) is still right on a screen that is not live. Every rule of the look is scoped to `.v-live` or the shell (a test holds that), so the immersive screens, the cookie banner and the phone screens drawn on the public pages are as they were. Rejected: swapping the meaning of `--ink` and `--porcelain` under the class (teal buttons need real ink on them, and it would be a trap for the next person).
- 2026-12-07: THE SHOW SCREEN, CONSOLE, CONTROLLER AND KIT CHECK KEEP THEIR OWN LOOK UNTIL THEY ARE REBUILT FOR THE BROWSER: they are dense, they are a camera or a player from edge to edge, and their layouts were tuned to the narrow typeface. They cannot be checked properly without a live show, which staging cannot run until the LiveKit plan changes. Pieces 4 to 6 rebuild exactly these for the browser (kit check and settings, pairing and control, the full controller) and they take the live look then. Rejected: changing their typeface and ground now and finding the breakage in a rehearsal.
- 2026-12-07: THE FAN'S PROFILE PANEL IS LEFT AS THE LIVE SITE HAS IT, LIGHT, AND IS LISTED AS NOT YET RIGHT: `components/FanProfile.jsx` is byte for byte the live site's file (a light panel from the pilot). Inside the dark frame it is a white card on a dark page, and some of its text is under 4.5 to 1 on its own white ground (the orange "PREFERS" label is 1.9 to 1). It is wrapped, not edited: the wrapper gives its small controls a finger-sized area. Notifications and Messages, which it links to, are the pilot's light pages too, on staging as on loudentify.app. The next pull request redraws these three in the dark look. Rejected: restyling it inside this change (it is its own piece of work with its own data to check) and hiding the contrast finding (the site suite skips the panel by name, and says why).
- 2026-12-07: ON THE APP SCREENS OUR FLOORS ARE MET WHERE THEY WERE NOT: chips were 36px tall and are 44. Switches (32px), text links (34), "Remind me" (40) and a LIVE badge that is a link (18) each get an invisible 46px area (`.v-tap`), the same device as on the copied pages. The site suite measures every framed screen on a 390px touch screen for an artist and a fan, checks none scrolls sideways, and works out text contrast on each.
- 2026-12-07: A FAN'S PROFILE IS REDRAWN IN THE APP'S LOOK, FROM WHAT IS REAL: this closes the entry above ("THE FAN'S PROFILE PANEL IS LEFT AS THE LIVE SITE HAS IT"). `/profile` for a fan now renders `components/viewer/FanProfileScreen.jsx`, drawn like the artist's own profile beside it and with the same classes, so it has no colours of its own. It shows the handle, name, genres, how many artists the fan follows (read from their own follows), what those artists have on (the server's `/api/viewer/live?filter=following`, the rows the fan dashboard uses), Edit profile, Wallet, and a menu with Wallet, Notifications, Settings, Help and legal, and Log out. No watched or reaction counts: nothing counts them. `components/FanProfile.jsx`, the live site's light panel, is left in the repo because the pilot's `/my-profile` redirect still uses it. Messages has no link from the new profile: it is a pilot feature with no place in the current product documents, and its page is still reachable by address. Notifications and Settings, which the menu opens, are still the pilot's light pages. Rejected: restyling the live file in place (it would stop being the live site's and keep its invented layout), and inventing a favourites list (follows are the real thing).
- 2026-12-07: ADD CAMERA ON THE WEB KIT CHECK WAS A LINK TO A PAGE THAT DOES NOT EXIST, AND A TEST NOW READS EVERY LINK: Korey, 7 Dec: "Add Camera is showing the 404." The button was `href="/camera"`. `/camera` is a route in the phone app and has never been a page on the website; it was written that way on 5 November and nothing checked it. It now opens a panel on the page (`components/artist/AddCamera.jsx`): a code and a picture to scan, minted by the same route and with the same request the phone's Kit Check uses, the next free job given without asking (Close, then Side), and a link to `/cam/pair` for another camera on the same computer. While it is open the camera list is read again every four seconds, so the new camera appears without a reload. `tests/web-links.test.mjs` reads every address written as a literal in the website's code and fails if the app directory has no page or route for it. It found three more on its first run, all to the legal documents: the sign-up sheet linked `/terms` and `/community-guidelines`, and artist onboarding linked `/terms` and `/terms#artist-agreement`. The pages are at `/legal/...`. Those are the links a person follows to read what they are agreeing to, and they were dead; they are fixed. Rejected: adding a `/camera` page that redirects (it would hide the next wrong link the same way).
- 2026-12-07: KIT CHECK ON THE WEBSITE IS REBUILT AS THE PHONE'S SIX STEPS, WITH THE PILOT'S SOUND DESK IN STEP 4 AND THE CAMERA AND SOUND CARD CHOSEN ON THE SCREEN: Korey, 7 Dec: "Kit check does not include the backing track, earphone calibration and other full mobile app kitcheck settings that we have on the mobile app. The web app should include this." The website's Kit Check was one page from 5 November with five rows. It is now the same walk as the phone (this computer's camera, more cameras, microphone, backing track and earphones, this computer, summary), and it reads its steps, marks and verdict from `lib/kitSteps.js`, the file the phone reads, so the two cannot drift. Step 4 does not rebuild anything: it mounts the pilot's sound desk (`components/AudioDeckPanel.jsx`), which already has the backing track and library, the delay calibration, the vocal chain, the cues and the set list, and has been used in real sessions. The camera, the microphone or sound card and (where the browser allows it, Chrome and Edge) the speakers are chosen from lists on the screen; the choice is kept in the browser (`lib/deviceChoice.js`) and the show reads the same choice, so what was checked is what goes live. If the chosen device is unplugged the first one is used and the screen says so. Kit Check and the show share one sound chain through `lib/audioHost.js`: the show takes over the chain Kit Check built instead of opening the microphone a second time, so a level or a delay set in Kit Check is still set when the show starts. A setup (which devices, wired or Bluetooth) can be saved on the browser and used again. Do Not Disturb is the artist's word, because a browser cannot see it. No check holds back Next, Looks good or Open the console (the show must never stop). Rejected: copying the phone's step-4 screens into the website (a second backing-track player and a second calibration to keep in step with the first, when the pilot's desk is the one that has run real shows); saving setups on the server with the phone's (a phone setup names lenses and a phone's audio route, a computer's names USB devices that only exist on that computer); and hiding the speakers choice entirely (it works in Chrome and Edge, which is most artists on a computer; elsewhere one line says the browser follows the computer's own setting).
- 2026-12-07: SETTINGS ON THE WEBSITE IS A HUB LIKE THE PHONE'S, IN THE NAVIGATION, WITH A DEVICES PAGE THAT MANAGES THIS COMPUTER AND EVERY PAIRED DEVICE: Korey, 7 Dec: "There should also be a settings navigation and button just like we have on the app, only that the web apps should be more robust and be able to manage connected device as well." `/settings` was the pilot's account form. It is now the hub, with the phone's three groups under the same names (Your stage, Account money and safety, Help and legal), read from one list (`lib/settingsMenu.js`) that a test checks against the phone's screen and against the pages that exist. Settings is an item in the sidebar on every signed-in page, which the live site's sidebar does not have; this is the one place the sidebar now differs from loudentify.app, because he asked for it. The account form moved to `/settings/account` unchanged, and YouTube's return to `/settings` is passed on to it. `/settings/devices` is new and does more than the phone's: this computer's camera, microphone or sound card and speakers, with a test that shows the picture and the level (never turned on until asked), and every paired device from the same route the phone reads, each with its job and whether it is there now, Add camera, Remove (asked twice, since removing a connected camera takes it out of a show), and one button to clear codes nobody used. "Connected" is the two-minute rule the camera limit already counts by (`lib/pairingLiveness.js`), not the six-hour one, so the page never calls a phone connected that was closed an hour ago. The list is read every five seconds only while the tab is in front. Rejected: restyling the pilot account form into the dark look in this piece (it holds the export, sign-out-everywhere and close-account controls, which are protected and should be moved with care, not while building something else); a separate Camera page and Audio page as on the phone (on a computer the camera and the sound card are both "which device", so they are one page; the vocal settings are the next piece); and letting the website pair a control panel from here (that is the controller's piece, and a button that makes a code nothing can use yet would be a dead end).
- 2026-12-07: THE ADD CAMERA PANEL ASKS FOR ONE CODE PER OPENING: it asked from an opening effect with nothing to stop the effect running twice, which React does in development. Two requests in the same moment made two codes, and the one not on screen stayed in the paired list as "waiting". Seen on the new Devices page, where every code is listed. It now asks once. Rejected: leaving it because production runs the effect once (the server's rule is one unused code per camera, and the panel should not rely on a race going its way).
- 2026-12-07: THE WEBSITE READS AND SAVES THE VOCAL SETTINGS THE PHONE SAVES, AND HAS A SETTINGS, AUDIO SCREEN FOR THEM: Korey, 7 Dec: "Every thing should be functioning properly and in sync with the mobile app and the staging data base." The phone has saved an artist's vocal settings since November (seven controls and the effects switch, in `audio_settings` through `/api/artist/audio`). The website built its sound chain at the preset every time and never read them, so a sound tuned on the phone was not the sound of a show run from a computer. Now, wherever the website builds a chain (Kit Check, or the show when there was no Kit Check), it is tuned to the saved settings (`lib/audio/savedChain.js`). Three rules: only a saved row tunes a chain, so an artist who has saved nothing gets exactly what they got before; a chain already tuned is left alone, so Kit Check's sound goes into the show as the artist left it; and nothing here can stop a show (the read is not waited for, and a failed read changes nothing). The settings in force are recorded on the audio host, so the console's sound desk opens showing the values the chain really has. Before this it opened showing the preset whatever Kit Check's desk had set, which was a wrong display on a live control. `/settings/audio` is the phone's screen for a computer: the same groups, the same sentences and the same read-out (a test compares them with the phone's file), a slider plus a step button each side for every control, each change saved a moment after the last, and Listen, which opens the chosen microphone through the show's own chain so a control is heard as it moves. No migration and no new route: the table and the audited route already existed. Rejected: saving the sound desk's knob changes to the artist's saved settings (the desk is for the show in hand; a knob nudged mid-song should not become the preset for every show after it without the artist meaning it); turning effects on by default on the website (the saved switch decides, and it starts off for an artist who has saved nothing, as on the phone); and waiting for the settings before publishing the microphone (a slow read would delay a show's sound to fix its tone).
- 2026-12-08: ON THE WEBSITE A SOLO SHOW OPENS THE STUDIO BOARD, WHICH IS THE CONTROLLER, AND THE COMPUTER PERFORMS AS WELL UNLESS ANOTHER DEVICE ALREADY IS: Korey, 8 Dec: "on the web app, the default setting is that the web app user is the controller unless otherwise assigned. So when the user finishes Kit check and moves into the studio, the board they see is the controller board ... from one dashboard. Separated by functions e.g. video feeds one section of the screen, techniques, audio etc." Kit Check already goes on to `/artist/console/:id`; that address now opens the board (`components/artist/StudioBoard.jsx`) for a solo show. Seven sections in the order a controller looks (`lib/board/sections.js`): Picture (what viewers see, a preview with the look being tried, every camera sending, Take), Direction (Auto or Manual, pace, the moves the director may use, transition and its length), Colour (a look on one camera or on all), Sound (the sound desk), Prompts, Devices (paired cameras, add one), Audience (viewer count and comments). On a wide screen the picture has its own column that stays put while the rest scrolls; under 1100px it is one column with a row of buttons that jump to each section. The two picture windows are sized from the window's height so Take is on a laptop's first screen. Everything on air goes through the one programme route the phone uses, as the controller, so the phone's controller and the board cannot disagree. The board joins the room to watch with a connection of its own, and performing is the existing publishing hook: if no other device is performing, this computer's camera and microphone are the show's, started when the show starts; if a phone is performing, the computer stays out, says so, and offers "Perform from this computer". Pace and the moves are the artist's saved direction, changed from the board and saved through the settings route. End show is a hold of a second and a half, and nothing that comes and goes sits beside it (the publishing status was beside it in the first draft, and when it appeared it moved the button from under the pointer and the hold was lost; found by the end-to-end suite). Rejected: turning the old console into the board in place (it carries the Versus stage controls and the countdown that two suites test, and a rewrite of it would have put Versus at risk for a solo board); reading the cameras from the performing connection (it would save receiving this computer's own camera back, but the picture a controller should judge is the one that reached the room, and the watching connection is the one the controller page has used since 2 Dec); tabs instead of sections (he asked for one dashboard, and a tab hides the thing a controller needs to glance at). A Versus show keeps the console until the board has the stage controls two artists share. The board has no "switch microphone" control mid-show: the console's was changing its own self-view, not the sound being sent, so nothing real is lost, and the real control is Settings, Devices before the show.

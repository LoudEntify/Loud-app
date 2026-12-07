-- The waitlist: people who asked to be told when Loudentify opens.
--
-- Korey, 7 Dec: "copy the current look on loudentify.app to the staging
-- web app. Every look and functionality." The live site's early access
-- page (/early-access) writes here. On the live site the table was made
-- by hand from docs/waitlist_migration.sql on the `main` branch; this is
-- that table, unchanged in shape, as a migration with a rollback, so it
-- reaches production through the pipeline like everything else.
--
-- SECURITY MODEL (the live site's, kept):
--   Row-level security is ON and there are NO policies. No key a browser
--   or a phone holds (anon, authenticated) can read, add, change or
--   remove a row. The only way in is the server, with the service role,
--   in app/api/waitlist/route.js, after it has rate-limited and checked
--   the request. Names and emails are therefore unreadable from the
--   public site even if the site itself were taken over. The public
--   counts on the page are three integers worked out on the server
--   (app/api/waitlist/count/route.js); no column crosses to a client.
--
-- Ritual (docs/CLAUDE.md §3): a new table with no foreign keys, so there
-- is no uuid/bigint question. The conflict target the route relies on
-- (a repeat sign-up is absorbed as success, error 23505) is the unique
-- index on (lower(email), role) below. Checked against staging before
-- writing: no table of this name exists there.
--
-- PRD: Accounts and Identity (pre-launch recruitment).
-- S&I: Database, Auth, Rate limiting.

create table if not exists public.waitlist_signups (
  id               uuid primary key default gen_random_uuid(),
  role             text not null check (role in ('artist', 'viewer')),
  email            text not null,
  name             text not null,
  city             text,            -- artists only; null for viewers
  genre            text,            -- artists only; null for viewers
  consent          boolean not null default false check (consent = true),
  consent_version  text not null,
  consent_at       timestamptz not null default now(),
  source           text not null default 'landing',
  created_at       timestamptz not null default now()
);

-- One person once per role: the same email may be an artist and a
-- viewer, never two artist rows. The route answers a repeat with the
-- same success as a first time, so it never tells a stranger whether an
-- email is already on the list.
create unique index if not exists waitlist_signups_email_role_uidx
  on public.waitlist_signups (lower(email), role);

-- The public counts are by role.
create index if not exists waitlist_signups_role_idx
  on public.waitlist_signups (role);

-- On, with no policies: the server only. Do NOT add an anon policy.
alter table public.waitlist_signups enable row level security;
-- Belt and braces: the API roles are given nothing on the table either,
-- so a policy added by mistake later still reads no rows.
revoke all on public.waitlist_signups from anon, authenticated;

-- What is in it, for export and erasure (a person on the waitlist has no
-- account, so erasure is by email, on request to the address in the
-- privacy notice).
insert into schema_data_classification (table_name, column_name, classification, lawful_basis, retention, exportable, erasable, notes) values
  ('waitlist_signups', 'email',           'personal', 'consent', 'until the person unsubscribes, or 12 months after launch', true, true, 'the address launch news is sent to'),
  ('waitlist_signups', 'name',            'personal', 'consent', 'until the person unsubscribes, or 12 months after launch', true, true, 'as typed by the person'),
  ('waitlist_signups', 'city',            'personal', 'consent', 'until the person unsubscribes, or 12 months after launch', true, true, 'artists only'),
  ('waitlist_signups', 'genre',           'personal', 'consent', 'until the person unsubscribes, or 12 months after launch', true, true, 'artists only; one of lib/genres.js'),
  ('waitlist_signups', 'role',            'personal', 'consent', 'until the person unsubscribes, or 12 months after launch', true, true, 'artist or viewer'),
  ('waitlist_signups', 'consent_version', 'system',   'legal_obligation', 'kept with the row: the wording the person agreed to', true, false, 'lib/waitlist.js CONSENT_VERSION'),
  ('waitlist_signups', 'consent_at',      'system',   'legal_obligation', 'kept with the row: when they agreed', true, false, null)
on conflict (table_name, column_name) do nothing;

-- ── verification (run against staging after apply; results in the PR) ──
-- select column_name, data_type, is_nullable from information_schema.columns where table_schema = 'public' and table_name = 'waitlist_signups' order by ordinal_position;
--   → id uuid NO, role text NO, email text NO, name text NO, city text YES, genre text YES, consent boolean NO,
--     consent_version text NO, consent_at timestamptz NO, source text NO, created_at timestamptz NO
-- select relrowsecurity from pg_class where oid = 'public.waitlist_signups'::regclass;            → true
-- select count(*) from pg_policies where schemaname = 'public' and tablename = 'waitlist_signups'; → 0
-- select grantee, privilege_type from information_schema.role_table_grants where table_name = 'waitlist_signups' and grantee in ('anon', 'authenticated'); → no rows
-- select indexname from pg_indexes where tablename = 'waitlist_signups' order by 1;
--   → waitlist_signups_email_role_uidx, waitlist_signups_pkey, waitlist_signups_role_idx
-- select count(*) from schema_data_classification where table_name = 'waitlist_signups';         → 7

notify pgrst, 'reload schema';

-- director_performances: one row per performance inside a show, and the
-- performance number on the sound facts and the per-camera recordings.
--
-- Korey, 20 Dec 2026: "let us have an active perform button. So we can
-- differentiate when an artist performs from when they are talking. So
-- the record/data flywheel only fires or takes effect when the perform
-- button is tapped and performance starts ... That way there will be
-- labelling for performance which we will use to train rather than the
-- whole video feed. So when artist tap perform they can choose if they
-- want to use a saved cue, auto director, or manual director."
--
-- A show is the whole broadcast; a performance is one song inside it.
-- Whether one is on is part of the show's programme (shows.program.perf,
-- lib/program.js), because every screen must agree on it at once. This
-- table is the record of them: the label training reads to know which
-- stretches of a show are a song, and who was asked to cut each.
--
-- Rules, as every director table (20261012010000_director_data_spike.sql):
--   - pseudonymous ids only; no names, no text an artist typed;
--   - schema_version on every row;
--   - RLS on, zero policies, no grants to anon/authenticated: only the
--     service role (API routes, after the ownership check) reads or writes.
--
-- Ritual:
--   - FK types: session_id is uuid, as director_sessions.id.
--   - information_schema.columns checked before writing: none of the
--     three changes exists on staging (director_performances absent;
--     director_audio and director_camera_recordings have no `performance`).
--   - Conflict target: (session_id, n) is unique, so a retried start
--     cannot write a performance twice.
--   - Not append-only: a row is given its end when the performance ends.
--   - director_audio is append-only by trigger (update and delete are
--     refused); adding a nullable column is neither, and no row is
--     rewritten.
--   - Verification queries at the foot; notify pgrst last.
--
-- Rollback: supabase/rollbacks/20261220140000_director_performances.sql

create table if not exists director_performances (
  id                 bigint generated always as identity primary key,
  session_id         uuid not null references director_sessions(id) on delete cascade,
  slot               text,
  -- The performance's number in the show, from 1.
  n                  integer not null check (n > 0),
  -- Who was asked to cut it: the track's saved cue sheet, the rules
  -- director, or a person.
  direction          text not null check (direction in ('cue', 'auto', 'manual')),
  -- The backing track loaded when it started, when there was one: { hash, playing, position_ms }.
  track              jsonb,
  started_at         timestamptz not null,
  started_offset_ms  integer,
  started_by         text check (started_by in ('artist', 'controller')),
  ended_at           timestamptz,
  ended_offset_ms    integer,
  -- 'show-end' when the show was ended with the performance still on.
  ended_by           text check (ended_by in ('artist', 'controller', 'show-end')),
  schema_version     smallint not null default 3,
  unique (session_id, n)
);
create index if not exists director_performances_session_idx on director_performances (session_id, started_at);

alter table director_audio              add column if not exists performance integer;
alter table director_camera_recordings  add column if not exists performance integer;

alter table director_performances enable row level security;
revoke all on director_performances from anon, authenticated;

-- Verification (run against staging after applying; record in the PR):
--   select column_name, data_type from information_schema.columns where table_name = 'director_performances' order by ordinal_position;
--   select table_name, column_name, data_type from information_schema.columns
--    where table_name in ('director_audio','director_camera_recordings') and column_name = 'performance';
--   select c.relname, c.relrowsecurity, (select count(*) from pg_policies p where p.tablename = c.relname) as policies
--     from pg_class c where c.relname = 'director_performances';
--   select has_table_privilege('anon', 'director_performances', 'select'), has_table_privilege('authenticated', 'director_performances', 'insert');

notify pgrst, 'reload schema';

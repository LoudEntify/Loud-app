-- 20261220120000_director_audio_and_camera_recordings.sql
--
-- Two more streams of the director data store (docs/DIRECTOR_DATA_SPEC.md),
-- asked for by Korey on 20 Dec 2026:
--
--   director_audio              B11. The sound facts of a show: half-second
--                               bins of vocal level, voice present and
--                               onsets, measured on the performing device
--                               (lib/audio/soundFacts.js) and sent about
--                               every twenty seconds. Numbers only. No audio
--                               is stored here or anywhere ("not collected,
--                               ever: raw audio").
--   director_camera_recordings  B1. One row per isolated recording of one
--                               camera in a show: which camera, which file,
--                               when it ran. Video only. Written by the
--                               server when per-camera recording is switched
--                               on (it is off until the LiveKit plan allows
--                               it: lib/pipeline/cameraRecordings.js).
--
-- Pre-flight (docs/CLAUDE.md migration ritual):
--   - FK types: session_id uuid -> director_sessions.id uuid (20261012010000).
--   - Neither table exists (checked on staging 20 Dec: information_schema
--     has no director_audio, no director_camera_recordings).
--   - Conflict targets: director_camera_recordings.egress_id is unique, so
--     a retried "recording started" cannot write the same recording twice.
--   - Policies: RLS on, ZERO policies, no grants to anon or authenticated,
--     exactly as the rest of the store: only the service role, from a
--     server route that has already checked who owns the show.
--   - director_audio is append-only (the shared director_append_only
--     trigger). director_camera_recordings is not: its row is finished
--     (ended_at, status) when the recording ends.
--   - Verification queries at the foot; notify pgrst last.
--
-- Rollback: supabase/rollbacks/20261220120000_director_audio_and_camera_recordings.sql

create table if not exists director_audio (
  id              bigint generated always as identity primary key,
  session_id      uuid not null references director_sessions(id) on delete cascade,
  slot            text,
  -- When the first bin began, by the server's clock (the device says how
  -- long ago it was, so two clocks never have to agree), and the same as
  -- milliseconds from the start of the show when the show has started.
  started_at      timestamptz not null,
  offset_ms       integer,
  bin_ms          smallint not null check (bin_ms between 100 and 5000),
  -- [[level dB, voice 0|1, onsets], ...], oldest first.
  bins            jsonb not null check (jsonb_typeof(bins) = 'array'),
  -- The backing track at the moment of sending, when one is loaded: { hash, playing, position_ms }.
  track           jsonb,
  created_at      timestamptz not null default now(),
  schema_version  smallint not null default 1
);
create index if not exists director_audio_session_idx on director_audio (session_id, started_at);
drop trigger if exists director_audio_append_only on director_audio;
create trigger director_audio_append_only before update or delete on director_audio
  for each row execute function director_append_only();

create table if not exists director_camera_recordings (
  id                 bigint generated always as identity primary key,
  session_id         uuid not null references director_sessions(id) on delete cascade,
  slot               text,
  role               text not null check (role in ('main', 'close', 'side', 'spare')),
  device_identity    text not null,
  track_sid          text,
  egress_id          text not null unique,
  bucket             text not null,
  object_path        text not null,
  started_at         timestamptz not null default now(),
  started_offset_ms  integer,
  ended_at           timestamptz,
  status             text not null default 'recording' check (status in ('recording', 'complete', 'failed')),
  has_audio          boolean not null default false check (has_audio = false),
  schema_version     smallint not null default 1
);
create index if not exists director_camera_recordings_session_idx on director_camera_recordings (session_id, started_at);

alter table director_audio              enable row level security;
alter table director_camera_recordings  enable row level security;
revoke all on director_audio, director_camera_recordings from anon, authenticated;

-- Verification (run against staging after applying; record in the PR):
--   select table_name, column_name, data_type from information_schema.columns
--    where table_name in ('director_audio','director_camera_recordings') order by 1, ordinal_position;
--   select c.relname, c.relrowsecurity, (select count(*) from pg_policies p where p.tablename = c.relname) as policies
--     from pg_class c where c.relname in ('director_audio','director_camera_recordings');
--   select event_object_table, trigger_name from information_schema.triggers where event_object_table = 'director_audio';
--   select has_table_privilege('anon', 'director_audio', 'select'), has_table_privilege('authenticated', 'director_camera_recordings', 'insert');

notify pgrst, 'reload schema';

-- The two storage buckets the app has always assumed exist.
--
-- WHY
-- Every upload and every signed URL in the app names a bucket:
--   recordings  private. Show recordings, B-roll under broll/, backing
--               tracks under tracks/ (lib/mediaQuota.js SHARED_BUCKET).
--   avatars     public. Profile photos, with the three policies written
--               in 20260818000600_recordings_and_avatars.sql.
-- On the pilot's database both were made by hand in the dashboard,
-- because an insert into storage.buckets from the SQL editor had failed
-- there (that migration's header records it). Nothing ever made them on
-- a database built from these migrations, so staging had neither: on
-- 30 November 2026 its only bucket was `director-spike`, and every
-- backing-track upload, B-roll upload and profile photo there was
-- refused by storage with "Bucket not found".
--
-- WHAT
-- Creates each bucket if it is not there. Where one already exists
-- (production, the pilot) the statement does nothing: it does not touch
-- the bucket's public flag, its limits or anything in it.
--
-- The insert runs as the migration role, which owns the storage schema's
-- data on a Supabase project. It was rehearsed against staging inside a
-- transaction that was rolled back before this file was written, and
-- the check at the bottom makes a silent failure impossible: if a bucket
-- is not there afterwards, the migration fails loudly instead.
--
-- No policy is added. `recordings` is reached only through the service
-- role and signed URLs, which is the pilot's posture and stays so.
--
-- ROLLBACK: supabase/rollbacks/20261130120000_storage_buckets.sql

insert into storage.buckets (id, name, public)
values ('recordings', 'recordings', false)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true)
on conflict (id) do nothing;

do $$
begin
  if not exists (select 1 from storage.buckets where id = 'recordings') then
    raise exception 'storage bucket "recordings" was not created';
  end if;
  if not exists (select 1 from storage.buckets where id = 'avatars') then
    raise exception 'storage bucket "avatars" was not created';
  end if;
  -- A private bucket that has become public is every recording and every
  -- unreleased track readable by URL. This migration never makes it so.
  -- Where one already exists its flag was set by hand in the dashboard
  -- (docs/recordings_migration.sql), which this file cannot see ahead of
  -- time, so it warns in the pipeline log instead of refusing a release
  -- over a setting it did not make. docs/NEEDS_KOREY.md lists the check.
  if exists (select 1 from storage.buckets where id = 'recordings' and public) then
    raise warning 'storage bucket "recordings" is PUBLIC; it must be private (Storage > recordings > Settings)';
  end if;
end $$;

notify pgrst, 'reload schema';

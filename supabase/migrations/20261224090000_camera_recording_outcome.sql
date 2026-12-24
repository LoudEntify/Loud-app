-- director_camera_recordings: what the recorder says became of each file.
--
-- Staging, 24 Dec 2026, the first show on the paid LiveKit plan (show
-- fa369ba1): five camera recordings were started and all five rows were
-- marked 'complete' the moment each was asked to stop. None of the five
-- files reached storage, and nothing in the row says so or says why. The
-- show's own recording failed the same night with "S3 upload failed: 413
-- EntityTooLarge" (the storage plan refuses a file over 50 MB), and that
-- was known only because the show's recording is checked against
-- LiveKit's answer after the upload. A camera's row was not.
--
-- A recorder finishes in two steps: it stops, then it uploads. Whether
-- the file exists is known only after the second. These three columns
-- hold LiveKit's answer once the upload is over
-- (lib/pipeline/cameraRecordings.js reconcileCameraRecordings):
--
--   checked_at   when LiveKit's final answer was written down. Null means
--                the row's status is still what was hoped, not what
--                happened. Training reads a file only where this is set
--                and status = 'complete'.
--   size_bytes   the size LiveKit reports for the uploaded file.
--   error        the recorder's own words when it failed.
--
-- Ritual:
--   - information_schema.columns checked on staging (24 Dec): the table
--     has 16 columns and none of these three.
--   - No FK, no conflict target and no policy changes: three nullable
--     columns on a table that already has RLS on, zero policies and no
--     grants to anon/authenticated (20261220120000). Nothing is rewritten.
--   - Not append-only: a row already has its status and end set later.
--   - Verification queries at the foot; notify pgrst last.
--
-- Rollback: supabase/rollbacks/20261224090000_camera_recording_outcome.sql

alter table director_camera_recordings add column if not exists checked_at timestamptz;
alter table director_camera_recordings add column if not exists size_bytes bigint check (size_bytes is null or size_bytes >= 0);
alter table director_camera_recordings add column if not exists error text;

-- The rows to check are the ones with no answer yet; there are few at any time.
create index if not exists director_camera_recordings_unchecked_idx on director_camera_recordings (session_id) where checked_at is null;

-- Verification (run against staging after applying; record in the PR):
--   select column_name, data_type, is_nullable from information_schema.columns
--    where table_name = 'director_camera_recordings' and column_name in ('checked_at','size_bytes','error') order by column_name;
--   select c.relrowsecurity, (select count(*) from pg_policies p where p.tablename = c.relname) as policies
--     from pg_class c where c.relname = 'director_camera_recordings';
--   select has_table_privilege('anon', 'director_camera_recordings', 'select'), has_table_privilege('authenticated', 'director_camera_recordings', 'update');
--   select indexname from pg_indexes where tablename = 'director_camera_recordings' and indexname = 'director_camera_recordings_unchecked_idx';

notify pgrst, 'reload schema';

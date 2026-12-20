-- Rollback for 20261220120000_director_audio_and_camera_recordings.sql.
--
-- Drops the two tables. What is lost: the sound facts of every show
-- recorded so far (they cannot be measured again: no audio is kept), and
-- the index of per-camera recordings (the files themselves stay in
-- storage and would have to be found by path).
--
-- Deploy the previous build first. The routes swallow a failed write to
-- either table, so a show carries on if the order is got wrong, but the
-- log would fill with errors.

drop table if exists public.director_camera_recordings;
drop table if exists public.director_audio;

notify pgrst, 'reload schema';

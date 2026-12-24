-- Rollback for 20261224090000_camera_recording_outcome.sql.
--
-- Takes away the recorder's final answer on each camera recording (when
-- it was checked, the file's size, the recorder's error). The rows stay,
-- with the status they had. Older code never reads these columns.
drop index if exists director_camera_recordings_unchecked_idx;
alter table if exists director_camera_recordings drop column if exists error;
alter table if exists director_camera_recordings drop column if exists size_bytes;
alter table if exists director_camera_recordings drop column if exists checked_at;
notify pgrst, 'reload schema';

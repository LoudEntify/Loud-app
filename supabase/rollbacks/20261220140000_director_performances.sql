-- Rollback for 20261220140000_director_performances.sql.
--
-- Takes away the record of performances and the performance number on
-- the sound facts and the per-camera recordings. The rows of sound facts
-- and recordings themselves are kept. shows.program keeps its `perf`
-- part, which older code ignores (lib/program.js normaliseProgram drops
-- keys it does not know).
alter table if exists director_camera_recordings drop column if exists performance;
alter table if exists director_audio             drop column if exists performance;
drop table if exists director_performances;
notify pgrst, 'reload schema';

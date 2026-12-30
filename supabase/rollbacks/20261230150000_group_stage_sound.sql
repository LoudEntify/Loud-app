-- Rollback for 20261230150000_group_stage_sound.sql
-- Drops the column. Nothing else reads it: with it gone every group
-- performance is performer only, which is the default it had.
alter table public.shows drop constraint if exists shows_stage_sound_check;
alter table public.shows drop column if exists stage_sound;
notify pgrst, 'reload schema';

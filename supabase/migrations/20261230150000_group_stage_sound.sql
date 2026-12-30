-- 20261230150000_group_stage_sound.sql
--
-- Group shows: whose sound goes out while one artist performs.
--
-- Korey, 30 Dec 2026: "When performer is performing, no other user's
-- audio should come up. However host should have control to overturn."
--
--   'performer'  only the artist on stage is heard in the finished
--                programme (the default, and how every performance starts)
--   'everyone'   the host has opened everybody's sound for this performance
--
-- It is a show-level fact beside versus_view, written only by the stage
-- route (service role) for the host. It means nothing outside a group
-- show and nothing while the artists are talking.
--
-- Read on staging before writing, 30 Dec:
--   * shows has no stage_sound column. 21 rows, all solo.
--   * Policies on shows: read_shows (select, everyone), insert_shows,
--     update_shows (the show's own artist_id only). So with a browser key
--     only the host could ever write this column, which is the rule. A
--     guest cannot. Proven in supabase/tests/group_stage_sound_access.sql.
--   * No trigger on shows.
--   * Column privileges on shows are per column (34 of them for anon and
--     authenticated). A new column gets the table's default privileges.
--
-- Rollback: supabase/rollbacks/20261230150000_group_stage_sound.sql

alter table public.shows
  add column if not exists stage_sound text not null default 'performer';

alter table public.shows drop constraint if exists shows_stage_sound_check;
alter table public.shows
  add constraint shows_stage_sound_check check (stage_sound in ('performer', 'everyone'));

comment on column public.shows.stage_sound is
  'Group shows: whose sound goes out while one artist performs. performer (default) or everyone (the host opened it). Reset to performer whenever the stage changes.';

notify pgrst, 'reload schema';

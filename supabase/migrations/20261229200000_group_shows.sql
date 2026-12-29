-- Group shows: three to ten artists in one show.
--
-- Korey, 29 Dec 2026: "Can we create the multi participant show path?"
-- His design, 7 Dec: up to ten artists, each in a different place, who
-- take turns. Talking: all of them in a grid on one page, like a
-- meeting. Performing: one main stage with the performer on it and the
-- others as video thumbnails. One control for Performing with a choice
-- of who, and one for Talking.
--
-- This migration only makes room in the database. It changes no
-- behaviour: nothing can create a group show until the routes that do
-- so are merged.
--
--   shows.performance_mode   may now be 'group' (as well as solo, versus)
--   shows.versus_view        the stage: 'conversation', or '<seat>_performing'
--                            for seats a to j. The column keeps its name;
--                            it has been "who is on stage" since Phase 2.
--                            Seats c to j are for group shows only.
--   show_slots.slot          seats a to j, and nothing else.
--   show_slots               an index for "which shows have I a seat in".
--
-- Seats live in show_slots, as a Versus guest's always has: one row per
-- seat, the invite token, who was invited, who took it. The host is seat
-- a and is shows.artist_id. No new table and no new column: who is in a
-- show and who is on stage are already one fact each (cardinality rule,
-- memory: "active performer state belongs on shows").
--
-- Ritual:
--   - Constraint names and definitions read from staging, 29 Dec:
--     shows_performance_mode_check (solo, versus),
--     shows_versus_view_check (conversation, a_performing, b_performing).
--     show_slots.slot has no check; staging holds 16 rows, all slot 'a'.
--     shows: 21 rows, all solo / conversation. So every existing row
--     satisfies every new check.
--   - FK types unchanged. No conflict target changes: show_slots primary
--     key is (show_id, slot), which the seat upserts use.
--   - Policies: none added, none changed. show_slots keeps RLS on with
--     zero policies (service role only). stage_requests is not touched:
--     its a/b checks stay, and a group show does not use it.
--   - Verification queries at the foot; notify pgrst last.
--
-- Rollback: supabase/rollbacks/20261229200000_group_shows.sql

alter table shows drop constraint if exists shows_performance_mode_check;
alter table shows add constraint shows_performance_mode_check
  check (performance_mode in ('solo', 'versus', 'group'));

alter table shows drop constraint if exists shows_versus_view_check;
alter table shows add constraint shows_versus_view_check
  check (versus_view in ('conversation',
    'a_performing', 'b_performing', 'c_performing', 'd_performing', 'e_performing',
    'f_performing', 'g_performing', 'h_performing', 'i_performing', 'j_performing'));

-- Only a group show has seats beyond b. A solo show or a Versus put on
-- 'e_performing' would be a stage with nobody on it.
alter table shows drop constraint if exists shows_stage_matches_mode;
alter table shows add constraint shows_stage_matches_mode
  check (performance_mode = 'group' or versus_view in ('conversation', 'a_performing', 'b_performing'));

alter table show_slots drop constraint if exists show_slots_slot_check;
alter table show_slots add constraint show_slots_slot_check
  check (slot in ('a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'));

-- "Which shows have I a seat in": an invited artist's own list of shows.
create index if not exists show_slots_claimed_user_idx on show_slots (claimed_by_user_id, show_id) where claimed_by_user_id is not null;

-- Verification (run against staging after applying; record in the PR):
--   select conname, pg_get_constraintdef(oid) from pg_constraint
--    where conname in ('shows_performance_mode_check','shows_versus_view_check','shows_stage_matches_mode','show_slots_slot_check') order by 1;
--   select c.relrowsecurity, (select count(*) from pg_policies p where p.tablename = c.relname) as policies
--     from pg_class c where c.relname = 'show_slots' and c.relnamespace = 'public'::regnamespace;
--   select has_table_privilege('anon','public.show_slots','select'), has_table_privilege('authenticated','public.show_slots','select');
--   select indexname from pg_indexes where tablename = 'show_slots' and indexname = 'show_slots_claimed_user_idx';
--   select performance_mode, versus_view, count(*) from shows group by 1, 2;

notify pgrst, 'reload schema';

-- Rollback for 20261229200000_group_shows.sql.
--
-- Puts back the two-artist limits. It will not guess what to do with a
-- group show that exists: it stops and says so. Cancel or delete those
-- shows first (they cannot be run by the older code in any case), then
-- run this again.
do $$
declare n int;
begin
  select count(*) into n from shows where performance_mode = 'group';
  if n > 0 then raise exception 'Rollback refused: % group show(s) exist. Remove them first.', n; end if;
  select count(*) into n from show_slots where slot not in ('a', 'b');
  if n > 0 then raise exception 'Rollback refused: % seat row(s) beyond seat b exist. Remove them first.', n; end if;
end $$;

drop index if exists show_slots_claimed_user_idx;
alter table show_slots drop constraint if exists show_slots_slot_check;
alter table shows drop constraint if exists shows_stage_matches_mode;
alter table shows drop constraint if exists shows_versus_view_check;
alter table shows add constraint shows_versus_view_check
  check (versus_view in ('conversation', 'a_performing', 'b_performing'));
alter table shows drop constraint if exists shows_performance_mode_check;
alter table shows add constraint shows_performance_mode_check
  check (performance_mode in ('solo', 'versus'));
notify pgrst, 'reload schema';

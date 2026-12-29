-- Group shows: what the database allows, and that seats stay closed to
-- every key a browser holds (20261229200000). Runs inside a rolled-back
-- transaction (scripts/db/run-sql-tests.sh).
\set ON_ERROR_STOP on
insert into auth.users (id, email) values
  ('30000000-0000-0000-0000-000000000001', 'group-host@test.invalid'),
  ('30000000-0000-0000-0000-000000000002', 'group-guest@test.invalid'),
  ('30000000-0000-0000-0000-000000000003', 'group-stranger@test.invalid');
insert into shows (id, room_name, slated_at, artist_id, title, delivery, is_synthetic, performance_mode)
  values ('31000000-0000-0000-0000-000000000001', 'test-room-group', now(), '30000000-0000-0000-0000-000000000001', 'Ten in a room', 'fixture', true, 'group'),
         ('31000000-0000-0000-0000-000000000002', 'test-room-solo-g', now(), '30000000-0000-0000-0000-000000000001', 'Solo', 'fixture', true, 'solo'),
         ('31000000-0000-0000-0000-000000000003', 'test-room-versus-g', now(), '30000000-0000-0000-0000-000000000001', 'Versus', 'fixture', true, 'versus');

do $$
declare cnt int;
begin
  -- a group show: any seat a to j may hold the stage
  update shows set versus_view = 'e_performing' where id = '31000000-0000-0000-0000-000000000001';
  update shows set versus_view = 'j_performing' where id = '31000000-0000-0000-0000-000000000001';
  update shows set versus_view = 'conversation' where id = '31000000-0000-0000-0000-000000000001';
  -- there is no eleventh seat
  begin
    update shows set versus_view = 'k_performing' where id = '31000000-0000-0000-0000-000000000001';
    raise exception 'FAIL: an eleventh seat took the stage';
  exception when check_violation then null; end;
  -- a solo show and a Versus keep their two-artist stage
  begin
    update shows set versus_view = 'c_performing' where id = '31000000-0000-0000-0000-000000000002';
    raise exception 'FAIL: a solo show was put on seat c';
  exception when check_violation then null; end;
  begin
    update shows set versus_view = 'c_performing' where id = '31000000-0000-0000-0000-000000000003';
    raise exception 'FAIL: a Versus was put on seat c';
  exception when check_violation then null; end;
  update shows set versus_view = 'b_performing' where id = '31000000-0000-0000-0000-000000000003';
  -- a group show on seat e cannot be turned into a Versus underneath it
  update shows set versus_view = 'e_performing' where id = '31000000-0000-0000-0000-000000000001';
  begin
    update shows set performance_mode = 'versus' where id = '31000000-0000-0000-0000-000000000001';
    raise exception 'FAIL: a show on seat e became a Versus';
  exception when check_violation then null; end;
  -- only the three kinds of show exist
  begin
    insert into shows (room_name, slated_at, performance_mode) values ('bad-mode-g', now(), 'crowd');
    raise exception 'FAIL: an unknown kind of show was accepted';
  exception when check_violation then null; end;

  -- seats: a to j, one row each, taken by a user
  insert into show_slots (show_id, slot, invite_token, invited_user_id) values
    ('31000000-0000-0000-0000-000000000001', 'b', gen_random_uuid(), '30000000-0000-0000-0000-000000000002'),
    ('31000000-0000-0000-0000-000000000001', 'j', gen_random_uuid(), null);
  update show_slots set claimed_by_user_id = '30000000-0000-0000-0000-000000000002', invite_accepted_at = now() where show_id = '31000000-0000-0000-0000-000000000001' and slot = 'b';
  begin
    insert into show_slots (show_id, slot) values ('31000000-0000-0000-0000-000000000001', 'k');
    raise exception 'FAIL: seat k was created';
  exception when check_violation then null; end;
  begin
    insert into show_slots (show_id, slot) values ('31000000-0000-0000-0000-000000000001', 'b');
    raise exception 'FAIL: seat b was created twice';
  exception when unique_violation then null; end;
  select count(*) into cnt from show_slots where claimed_by_user_id = '30000000-0000-0000-0000-000000000002';
  if cnt <> 1 then raise exception 'FAIL: the guest should hold exactly one seat, got %', cnt; end if;
end $$;

-- Seats hold invite tokens. No key a browser holds may read or write one: not a stranger, not the guest, not the host.
do $$
declare cnt int; uid text;
begin
  set local role anon;
  begin
    select count(*) into cnt from show_slots;
    if cnt <> 0 then raise exception 'FAIL: anon read % seat row(s)', cnt; end if;
  exception when insufficient_privilege then null; end;
  set local role authenticated;
  foreach uid in array array['30000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001'] loop
    perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
    begin
      select count(*) into cnt from show_slots;
      if cnt <> 0 then raise exception 'FAIL: % read % seat row(s)', uid, cnt; end if;
    exception when insufficient_privilege then null; end;
    begin
      update show_slots set claimed_by_user_id = uid::uuid where slot = 'j';
      get diagnostics cnt = row_count;
      if cnt <> 0 then raise exception 'FAIL: % took a seat with a browser key', uid; end if;
    exception when insufficient_privilege then null; end;
    begin
      insert into show_slots (show_id, slot, claimed_by_user_id) values ('31000000-0000-0000-0000-000000000001', 'c', uid::uuid);
      raise exception 'FAIL: % created a seat with a browser key', uid;
    exception when insufficient_privilege then null; end;
  end loop;
  -- a signed-in stranger cannot put anybody on stage by writing the show
  perform set_config('request.jwt.claims', json_build_object('sub', '30000000-0000-0000-0000-000000000003', 'role', 'authenticated')::text, true);
  begin
    update shows set versus_view = 'b_performing' where id = '31000000-0000-0000-0000-000000000001';
    get diagnostics cnt = row_count;
    if cnt <> 0 then raise exception 'FAIL: a stranger changed who is on stage'; end if;
  exception when insufficient_privilege then null; end;
end $$;

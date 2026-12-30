-- Group shows: whose sound goes out while one performs (20261230150000).
-- The column's values, its default, and that only the host's own key
-- could ever write it. Runs inside a rolled-back transaction.
\set ON_ERROR_STOP on
insert into auth.users (id, email) values
  ('32000000-0000-0000-0000-000000000001', 'sound-host@test.invalid'),
  ('32000000-0000-0000-0000-000000000002', 'sound-guest@test.invalid'),
  ('32000000-0000-0000-0000-000000000003', 'sound-stranger@test.invalid');
insert into shows (id, room_name, slated_at, artist_id, title, delivery, is_synthetic, performance_mode)
  values ('33000000-0000-0000-0000-000000000001', 'test-room-sound', now(), '32000000-0000-0000-0000-000000000001', 'Ten in a room', 'fixture', true, 'group');
insert into show_slots (show_id, slot, invite_token, invited_user_id, claimed_by_user_id, invite_accepted_at)
  values ('33000000-0000-0000-0000-000000000001', 'b', gen_random_uuid(), '32000000-0000-0000-0000-000000000002', '32000000-0000-0000-0000-000000000002', now());

do $$
declare v text; cnt int; uid text;
begin
  select stage_sound into v from shows where id = '33000000-0000-0000-0000-000000000001';
  if v <> 'performer' then raise exception 'FAIL: a show should start with only the performer heard, got %', v; end if;
  update shows set stage_sound = 'everyone' where id = '33000000-0000-0000-0000-000000000001';
  update shows set stage_sound = 'performer' where id = '33000000-0000-0000-0000-000000000001';
  begin
    update shows set stage_sound = 'nobody' where id = '33000000-0000-0000-0000-000000000001';
    raise exception 'FAIL: an unknown sound setting was accepted';
  exception when check_violation then null; end;
  begin
    update shows set stage_sound = null where id = '33000000-0000-0000-0000-000000000001';
    raise exception 'FAIL: the sound setting was emptied';
  exception when not_null_violation then null; end;

  -- With a browser key: not a visitor, not a stranger, not a guest in the show.
  set local role anon;
  begin
    update shows set stage_sound = 'everyone' where id = '33000000-0000-0000-0000-000000000001';
    get diagnostics cnt = row_count;
    if cnt <> 0 then raise exception 'FAIL: a visitor opened everybody''s sound'; end if;
  exception when insufficient_privilege then null; end;
  set local role authenticated;
  foreach uid in array array['32000000-0000-0000-0000-000000000003', '32000000-0000-0000-0000-000000000002'] loop
    perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
    begin
      update shows set stage_sound = 'everyone' where id = '33000000-0000-0000-0000-000000000001';
      get diagnostics cnt = row_count;
      if cnt <> 0 then raise exception 'FAIL: % opened everybody''s sound with a browser key', uid; end if;
    exception when insufficient_privilege then null; end;
  end loop;
  reset role;
  select stage_sound into v from shows where id = '33000000-0000-0000-0000-000000000001';
  if v <> 'performer' then raise exception 'FAIL: the sound setting changed, got %', v; end if;
end $$;

-- supabase/tests/messages_and_clips_access.sql
-- Permission tests for 20270102100000 (clips) and 20270102150000 (messages).
\set ON_ERROR_STOP on

insert into auth.users (id, email) values
  ('30000000-0000-0000-0000-000000000001', 'msg-a@test.invalid'),
  ('30000000-0000-0000-0000-000000000002', 'msg-b@test.invalid'),
  ('30000000-0000-0000-0000-000000000003', 'msg-c@test.invalid');
insert into messages (sender_id, recipient_id, body) values
  ('30000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 'for b');
insert into push_tokens (token, user_id) values ('ExponentPushToken[test-a-token]', '30000000-0000-0000-0000-000000000001');

do $$
declare
  a uuid := '30000000-0000-0000-0000-000000000001';
  c uuid := '30000000-0000-0000-0000-000000000003';
  n int;
begin
  set local role anon;
  begin select count(*) into n from messages; raise exception 'FAIL: anon read messages';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from messages;
  if n <> 0 then raise exception 'FAIL: a third person read % messages', n; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  select count(*) into n from messages;
  if n <> 1 then raise exception 'FAIL: the sender saw % messages', n; end if;
  begin insert into messages (sender_id, recipient_id, body) values (a, c, 'direct'); raise exception 'FAIL: a device wrote a message';
  exception when insufficient_privilege then null; end;
  begin update messages set body = 'changed'; raise exception 'FAIL: a device changed a message';
  exception when insufficient_privilege then null; end;
  begin select count(*) into n from push_tokens; raise exception 'FAIL: a device read push tokens';
  exception when insufficient_privilege then null; end;
  begin select count(*) into n from message_reports; raise exception 'FAIL: a device read reports';
  exception when insufficient_privilege then null; end;

  -- where a recording or clip lives is the server's to say
  begin update recordings set storage_path = 'x' where artist_id = a; raise exception 'FAIL: a device wrote recordings.storage_path';
  exception when insufficient_privilege then null; end;
  begin update clips set storage_path = 'x' where artist_id = a; raise exception 'FAIL: a device wrote clips.storage_path';
  exception when insufficient_privilege then null; end;
  update clips set title = 'mine' where artist_id = a;
  update recordings set visibility = 'private' where artist_id = a;
end $$;

-- supabase/tests/waitlist_access.sql
-- Permission tests for waitlist_signups (20261207100000).
-- Every role, including the negative cases (docs/CLAUDE.md §3).
--
-- The rule being proved: names and emails on the waitlist can be read,
-- added, changed and removed by the server alone. Nobody holding a key
-- a browser or a phone has (anon, or any signed-in person, including
-- one whose own email is on the list) gets a single row or column.
\set ON_ERROR_STOP on

insert into auth.users (id, email) values ('21000000-0000-0000-0000-000000000001', 'on-the-list@test.invalid');
insert into public.waitlist_signups (role, email, name, city, genre, consent, consent_version) values
  ('artist', 'on-the-list@test.invalid', 'Test Artist', 'Leeds', 'Afrobeats', true, 'test-v1'),
  ('viewer', 'someone-else@test.invalid', 'Test Fan', null, null, true, 'test-v1');

do $$
declare
  me uuid := '21000000-0000-0000-0000-000000000001';
  n int;
begin
  -- anon: not a row, not a count, not a column.
  set local role anon;
  begin
    select count(*) into n from public.waitlist_signups;
    if n <> 0 then raise exception 'FAIL: anon counted % waitlist rows', n; end if;
  exception when insufficient_privilege then null; end;
  begin
    perform email from public.waitlist_signups limit 1;
    if found then raise exception 'FAIL: anon read an email off the waitlist'; end if;
  exception when insufficient_privilege then null; end;
  begin
    insert into public.waitlist_signups (role, email, name, consent, consent_version) values ('viewer', 'anon@test.invalid', 'Anon', true, 'test-v1');
    raise exception 'FAIL: anon wrote to the waitlist directly, past the route''s checks';
  exception when insufficient_privilege then null; end;

  -- A signed-in person, whose own email is on the list: still nothing.
  -- (They have no account link to the row; the list is not theirs to read.)
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated', 'email', 'on-the-list@test.invalid')::text, true);
  set local role authenticated;
  begin
    select count(*) into n from public.waitlist_signups;
    if n <> 0 then raise exception 'FAIL: a signed-in person counted % waitlist rows', n; end if;
  exception when insufficient_privilege then null; end;
  begin
    perform name from public.waitlist_signups where lower(email) = 'on-the-list@test.invalid';
    if found then raise exception 'FAIL: a signed-in person read their own waitlist row'; end if;
  exception when insufficient_privilege then null; end;
  begin
    insert into public.waitlist_signups (role, email, name, consent, consent_version) values ('viewer', 'me@test.invalid', 'Me', true, 'test-v1');
    raise exception 'FAIL: a signed-in person wrote to the waitlist directly';
  exception when insufficient_privilege then null; end;
  begin
    update public.waitlist_signups set name = 'Changed' where lower(email) = 'on-the-list@test.invalid';
    if found then raise exception 'FAIL: a signed-in person changed a waitlist row'; end if;
  exception when insufficient_privilege then null; end;
  begin
    delete from public.waitlist_signups where lower(email) = 'someone-else@test.invalid';
    if found then raise exception 'FAIL: a signed-in person removed someone from the waitlist'; end if;
  exception when insufficient_privilege then null; end;

  -- The server reads and writes, which is how the route works.
  set local role service_role;
  perform set_config('request.jwt.claims', null, true);
  select count(*) into n from public.waitlist_signups;
  if n <> 2 then raise exception 'FAIL: the service role sees % rows, expected 2', n; end if;
  insert into public.waitlist_signups (role, email, name, consent, consent_version) values ('viewer', 'on-the-list@test.invalid', 'Test Artist', true, 'test-v1');
  select count(*) into n from public.waitlist_signups where lower(email) = 'on-the-list@test.invalid';
  if n <> 2 then raise exception 'FAIL: the same email could not be both an artist and a viewer'; end if;

  -- The same person twice in the same role is one row, whatever the capitals.
  begin
    insert into public.waitlist_signups (role, email, name, consent, consent_version) values ('artist', 'On-The-List@Test.invalid', 'Again', true, 'test-v1');
    raise exception 'FAIL: a second artist row for the same email was accepted';
  exception when unique_violation then null; end;
  -- Nobody is on the list without having agreed.
  begin
    insert into public.waitlist_signups (role, email, name, consent, consent_version) values ('viewer', 'no-consent@test.invalid', 'No', false, 'test-v1');
    raise exception 'FAIL: a row without consent was accepted';
  exception when check_violation then null; end;
  begin
    insert into public.waitlist_signups (role, email, name, consent, consent_version) values ('promoter', 'role@test.invalid', 'Role', true, 'test-v1');
    raise exception 'FAIL: a role that is neither artist nor viewer was accepted';
  exception when check_violation then null; end;

  reset role;
end $$;

-- The table is closed by construction, not by a policy that could be loosened.
do $$
declare n int;
begin
  if not (select relrowsecurity from pg_class where oid = 'public.waitlist_signups'::regclass) then raise exception 'FAIL: row-level security is off on waitlist_signups'; end if;
  select count(*) into n from pg_policies where schemaname = 'public' and tablename = 'waitlist_signups';
  if n <> 0 then raise exception 'FAIL: waitlist_signups has % policies; it must have none', n; end if;
  select count(*) into n from schema_data_classification where table_name = 'waitlist_signups';
  if n <> 7 then raise exception 'FAIL: % of the waitlist''s columns are classified, expected 7', n; end if;
end $$;

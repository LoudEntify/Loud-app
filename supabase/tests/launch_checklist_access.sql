-- The shared rate limit (20261230170000): it counts, it refuses past the
-- limit, a new window starts clean, and no key a browser holds can read
-- the counters, write them, or call the function. Rolled back afterwards.
\set ON_ERROR_STOP on
do $$
declare ok boolean; i int; cnt int;
begin
  for i in 1..3 loop
    select public.rate_limit_hit('test:u:1', 3, 3600) into ok;
    if not ok then raise exception 'FAIL: try % of 3 was refused', i; end if;
  end loop;
  select public.rate_limit_hit('test:u:1', 3, 3600) into ok;
  if ok then raise exception 'FAIL: the fourth try in the window was allowed'; end if;
  select public.rate_limit_hit('test:u:2', 3, 3600) into ok;
  if not ok then raise exception 'FAIL: another user shares the counter'; end if;
  select hits into cnt from api_rate_limits where bucket = 'test:u:1';
  if cnt <> 4 then raise exception 'FAIL: expected 4 hits counted, got %', cnt; end if;
  -- an earlier window does not count against this one
  update api_rate_limits set window_start = window_start - interval '2 hours' where bucket = 'test:u:1';
  select public.rate_limit_hit('test:u:1', 3, 3600) into ok;
  if not ok then raise exception 'FAIL: a new window did not start clean'; end if;

  set local role anon;
  begin
    select count(*) into cnt from api_rate_limits;
    if cnt <> 0 then raise exception 'FAIL: anon read % counter(s)', cnt; end if;
  exception when insufficient_privilege then null; end;
  begin
    perform public.rate_limit_hit('test:anon', 1, 60);
    raise exception 'FAIL: anon called the rate limit function';
  exception when insufficient_privilege then null; end;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-000000000009', 'role', 'authenticated')::text, true);
  begin
    delete from api_rate_limits;
    get diagnostics cnt = row_count;
    if cnt <> 0 then raise exception 'FAIL: a signed-in user cleared % counter(s)', cnt; end if;
  exception when insufficient_privilege then null; end;
  begin
    perform public.rate_limit_hit('test:user', 1, 60);
    raise exception 'FAIL: a signed-in user called the rate limit function';
  exception when insufficient_privilege then null; end;
  reset role;

  -- the flagged functions are pinned, and the consent trigger function cannot be called by name
  select count(*) into cnt from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname, p.proname) in (('audit', 'compute_row_hash'), ('audit', 'audit_log_append_only'), ('public', 'wallet_transactions_append_only'),
      ('public', 'show_session_state_touch'), ('public', 'set_lists_touch'), ('public', 'wallet_transactions_check_double_entry'), ('public', 'director_append_only'))
    and (p.proconfig is null or not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%'));
  if cnt <> 0 then raise exception 'FAIL: % flagged function(s) still have no search path', cnt; end if;
  if has_function_privilege('anon', 'public.log_consent_change()', 'execute') or has_function_privilege('authenticated', 'public.log_consent_change()', 'execute') then
    raise exception 'FAIL: the consent trigger function can still be called from a browser';
  end if;
  -- seats keep exactly one index on (show_id, slot): the primary key
  select count(*) into cnt from pg_indexes where tablename = 'show_slots' and indexdef like '%(show_id, slot)%';
  if cnt <> 1 then raise exception 'FAIL: show_slots has % indexes on (show_id, slot)', cnt; end if;
end $$;

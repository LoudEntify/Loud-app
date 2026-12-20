-- Access checks for director_performances (20261220140000). Runs inside a
-- rolled-back transaction (scripts/db/run-sql-tests.sh).
\set ON_ERROR_STOP on
do $$
declare sid uuid; cnt int;
begin
  -- anon and authenticated: no read and no write
  set local role anon;
  begin
    perform * from director_performances limit 1;
    raise exception 'FAIL: anon read director_performances';
  exception when insufficient_privilege then null; end;
  set local role authenticated;
  begin
    perform * from director_performances limit 1;
    raise exception 'FAIL: authenticated read director_performances';
  exception when insufficient_privilege then null; end;
  begin
    insert into director_performances (session_id, n, direction, started_at) values (gen_random_uuid(), 1, 'auto', now());
    raise exception 'FAIL: authenticated inserted director_performances';
  exception when insufficient_privilege then null; end;
  begin
    update director_performances set ended_at = now();
    raise exception 'FAIL: authenticated updated director_performances';
  exception when insufficient_privilege then null; end;

  -- service_role: writes one, ends it, and cannot write the same number twice
  set local role service_role;
  insert into director_sessions (kind, show_id) values ('show', 'show-perf-test') returning id into sid;
  insert into director_performances (session_id, slot, n, direction, track, started_at, started_offset_ms, started_by)
    values (sid, 'a', 1, 'cue', '{"hash":"abcdef0123456789","playing":false,"position_ms":0}', now(), 61000, 'artist');
  update director_performances set ended_at = now(), ended_offset_ms = 240000, ended_by = 'artist' where session_id = sid and n = 1 and ended_at is null;
  get diagnostics cnt = row_count;
  if cnt <> 1 then raise exception 'FAIL: a performance could not be ended (% rows)', cnt; end if;
  insert into director_performances (session_id, n, direction, started_at) values (sid, 1, 'auto', now()) on conflict (session_id, n) do nothing;
  select count(*) into cnt from director_performances where session_id = sid;
  if cnt <> 1 then raise exception 'FAIL: performance 1 was written twice'; end if;

  -- what is not a performance is refused
  begin
    insert into director_performances (session_id, n, direction, started_at) values (sid, 2, 'random', now());
    raise exception 'FAIL: a direction that is not one was accepted';
  exception when check_violation then null; end;
  begin
    insert into director_performances (session_id, n, direction, started_at) values (sid, 0, 'auto', now());
    raise exception 'FAIL: performance 0 was accepted';
  exception when check_violation then null; end;
  begin
    insert into director_performances (session_id, n, direction, started_at, ended_by) values (sid, 3, 'auto', now(), 'viewer');
    raise exception 'FAIL: an ender that is not one was accepted';
  exception when check_violation then null; end;

  -- the sound facts and the recordings carry the performance they belong to
  insert into director_audio (session_id, started_at, offset_ms, bin_ms, bins, performance) values (sid, now(), 61000, 500, '[[-30,1,1]]', 1);
  insert into director_camera_recordings (session_id, role, device_identity, egress_id, bucket, object_path, performance) values (sid, 'close', 'camfeed-a-close-1', 'EG_perf_1', 'b', 'p', 1);
  select count(*) into cnt from director_audio a join director_performances p on p.session_id = a.session_id and p.n = a.performance where a.session_id = sid;
  if cnt <> 1 then raise exception 'FAIL: sound facts do not join to their performance'; end if;

  -- a show's record going takes its performances with it (a record with
  -- no sound facts: those are append-only, and retention removes them as
  -- the table owner, 20261012010000)
  insert into director_sessions (kind, show_id) values ('show', 'show-perf-test-2') returning id into sid;
  insert into director_performances (session_id, n, direction, started_at) values (sid, 1, 'manual', now());
  delete from director_sessions where id = sid;
  select count(*) into cnt from director_performances where session_id = sid;
  if cnt <> 0 then raise exception 'FAIL: performances outlived their show''s record'; end if;
end $$;
select 'director_performances access: ok' as result;

-- Access checks for director_audio and director_camera_recordings
-- (20261220120000). Runs inside a rolled-back transaction
-- (scripts/db/run-sql-tests.sh).
\set ON_ERROR_STOP on
do $$
declare sid uuid; n int;
begin
  -- anon and authenticated: no read and no write on either table
  set local role anon;
  begin
    perform * from director_audio limit 1;
    raise exception 'FAIL: anon read director_audio';
  exception when insufficient_privilege then null; end;
  begin
    perform * from director_camera_recordings limit 1;
    raise exception 'FAIL: anon read director_camera_recordings';
  exception when insufficient_privilege then null; end;
  set local role authenticated;
  begin
    perform * from director_audio limit 1;
    raise exception 'FAIL: authenticated read director_audio';
  exception when insufficient_privilege then null; end;
  begin
    insert into director_audio (session_id, started_at, bin_ms, bins) values (gen_random_uuid(), now(), 500, '[]');
    raise exception 'FAIL: authenticated inserted director_audio';
  exception when insufficient_privilege then null; end;
  begin
    insert into director_camera_recordings (session_id, role, device_identity, egress_id, bucket, object_path) values (gen_random_uuid(), 'close', 'x', 'EG_x', 'b', 'p');
    raise exception 'FAIL: authenticated inserted director_camera_recordings';
  exception when insufficient_privilege then null; end;

  -- service_role: writes both
  set local role service_role;
  insert into director_sessions (kind, show_id) values ('show', 'show-audio-test') returning id into sid;
  insert into director_audio (session_id, slot, started_at, offset_ms, bin_ms, bins, track)
    values (sid, 'a', now(), 12000, 500, '[[-54,0,0],[-21,1,2]]', '{"hash":"abcdef0123456789","playing":true,"position_ms":4200}');
  insert into director_camera_recordings (session_id, slot, role, device_identity, track_sid, egress_id, bucket, object_path, started_offset_ms)
    values (sid, 'a', 'close', 'camfeed-a-close-1', 'TR_1', 'EG_test_1', 'director-cameras', 'u/show/close-1.mp4', 0);

  -- the sound facts are append-only, for the service role too
  begin
    update director_audio set bin_ms = 250 where session_id = sid;
    raise exception 'FAIL: director_audio accepted an UPDATE';
  exception when others then
    if sqlerrm not like '%append-only%' then raise; end if;
  end;
  -- a recording's row is finished when the recording ends
  update director_camera_recordings set ended_at = now(), status = 'complete' where egress_id = 'EG_test_1';
  select count(*) into n from director_camera_recordings where session_id = sid and status = 'complete';
  if n <> 1 then raise exception 'FAIL: the recording row was not finished, got %', n; end if;
  -- the same recording cannot be written twice
  begin
    insert into director_camera_recordings (session_id, role, device_identity, egress_id, bucket, object_path) values (sid, 'close', 'camfeed-a-close-1', 'EG_test_1', 'director-cameras', 'u/show/close-1b.mp4');
    raise exception 'FAIL: one recording written twice';
  exception when unique_violation then null; end;
  -- and it can never say it holds audio
  begin
    insert into director_camera_recordings (session_id, role, device_identity, egress_id, bucket, object_path, has_audio) values (sid, 'side', 'camfeed-a-side-1', 'EG_test_2', 'director-cameras', 'u/show/side-1.mp4', true);
    raise exception 'FAIL: a camera recording claimed audio';
  exception when check_violation then null; end;
  -- bins must be a list
  begin
    insert into director_audio (session_id, started_at, bin_ms, bins) values (sid, now(), 500, '{}');
    raise exception 'FAIL: bins that are not a list were accepted';
  exception when check_violation then null; end;
end $$;

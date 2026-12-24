-- Access checks for the recorder's final answer on a camera recording
-- (20261224090000: checked_at, size_bytes, error). Runs inside a
-- rolled-back transaction (scripts/db/run-sql-tests.sh).
\set ON_ERROR_STOP on
do $$
declare sid uuid; cnt int;
begin
  -- service_role writes a recording and, later, what became of it
  set local role service_role;
  insert into director_sessions (kind, show_id) values ('show', 'show-outcome-test') returning id into sid;
  insert into director_camera_recordings (session_id, slot, role, device_identity, track_sid, egress_id, bucket, object_path, status)
    values (sid, 'a', 'main', 'camfeed-a-main-1', 'TR_o1', 'EG_outcome_1', 'recordings', 'training/cameras/x/p1-a-main-TR_o1-1', 'complete'),
           (sid, 'a', 'close', 'camfeed-a-close-1', 'TR_o2', 'EG_outcome_2', 'recordings', 'training/cameras/x/p1-a-close-TR_o2-1', 'complete');
  -- a new row has no answer yet
  select count(*) into cnt from director_camera_recordings where session_id = sid and checked_at is null and size_bytes is null and error is null;
  if cnt <> 2 then raise exception 'FAIL: a new row should have no outcome, got %', cnt; end if;
  update director_camera_recordings set status = 'complete', size_bytes = 18200344, object_path = 'training/cameras/x/p1-a-main-TR_o1-1.mp4', checked_at = now() where egress_id = 'EG_outcome_1';
  update director_camera_recordings set status = 'failed', error = 'S3 upload failed: 413 EntityTooLarge', checked_at = now() where egress_id = 'EG_outcome_2';
  select count(*) into cnt from director_camera_recordings where session_id = sid and checked_at is not null;
  if cnt <> 2 then raise exception 'FAIL: the outcome was not written, got %', cnt; end if;
  select count(*) into cnt from director_camera_recordings where session_id = sid and status = 'complete' and checked_at is not null and size_bytes > 0;
  if cnt <> 1 then raise exception 'FAIL: exactly one file is usable, got %', cnt; end if;
  -- a size below nothing is refused
  begin
    update director_camera_recordings set size_bytes = -1 where egress_id = 'EG_outcome_1';
    raise exception 'FAIL: a negative size was accepted';
  exception when check_violation then null; end;

  -- anon and authenticated: still no read and no write, the new columns included
  set local role anon;
  begin
    perform error, size_bytes, checked_at from director_camera_recordings limit 1;
    raise exception 'FAIL: anon read the outcome of a camera recording';
  exception when insufficient_privilege then null; end;
  set local role authenticated;
  begin
    perform error, size_bytes, checked_at from director_camera_recordings limit 1;
    raise exception 'FAIL: authenticated read the outcome of a camera recording';
  exception when insufficient_privilege then null; end;
  begin
    update director_camera_recordings set status = 'complete', error = null, checked_at = now() where egress_id = 'EG_outcome_2';
    raise exception 'FAIL: authenticated rewrote the outcome of a camera recording';
  exception when insufficient_privilege then null; end;
end $$;

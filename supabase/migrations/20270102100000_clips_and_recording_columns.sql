-- Clips are cut by the server (2 Jan 2027), and a person's own device may
-- change only what it has a reason to change.
--
-- Before this, the row-level policies let an artist write every column of
-- their own recordings and clips, storage_path included, and the server
-- signs whatever path a row holds. So the columns are narrowed: the server
-- (service role) writes rows and paths; a device changes names and who can
-- see them.

revoke insert, update on public.recordings from anon, authenticated;
grant update (title, visibility, clip_start_ms, clip_end_ms) on public.recordings to authenticated;

revoke insert, update on public.clips from anon, authenticated;
grant update (title, visibility) on public.clips to authenticated;

-- Discover reads public clips newest first.
create index if not exists clips_public_new_idx on public.clips (created_at desc) where visibility = 'public';

notify pgrst, 'reload schema';

-- Verify (expect: clip_end_ms, clip_start_ms, title, visibility):
--   select column_name from information_schema.column_privileges
--   where table_name = 'recordings' and grantee = 'authenticated' and privilege_type = 'UPDATE' order by 1;

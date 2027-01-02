grant insert, update on public.recordings to anon, authenticated;
grant insert, update on public.clips to anon, authenticated;
drop index if exists public.clips_public_new_idx;
notify pgrst, 'reload schema';

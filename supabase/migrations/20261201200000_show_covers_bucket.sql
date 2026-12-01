-- A storage bucket for show covers: a picture or a short video.
--
-- Korey, 1 Dec, point 8: "Add cover image is not functional, can we make
-- it functional. Also make it possible to upload a picture or video file
-- of not more than 50 MB."
--
-- PUBLIC, on purpose, and the only public bucket besides `avatars`: a
-- cover is an advert for a show. It is drawn on Discover and on the
-- show's public page for people who are not signed in, exactly as an
-- avatar is. Nothing private ever goes here. Recordings and backing
-- tracks stay in `recordings`, which is private.
--
-- The limits are on the bucket itself, so storage refuses a file that is
-- too big or of another type even if a route were wrong about it:
--   file_size_limit     52428800 bytes (50 MB)
--   allowed_mime_types  the picture and video types in lib/showCover.js
--
-- WHO CAN WRITE: nobody directly. There is no insert, update or delete
-- policy for this bucket on storage.objects, so the anon and signed-in
-- keys cannot write to it at all. Files arrive only through an address
-- our own server signs for a signed-in artist, into that artist's own
-- folder (app/api/artist/cover/upload-url). Reading needs no policy:
-- a public bucket serves its files by address.
--
-- Checked before writing: storage.buckets has id, name, public,
-- file_size_limit (bigint) and allowed_mime_types (text[]); id is the
-- primary key, which is the conflict target. No table of ours changes:
-- the cover's address goes in shows.cover_url, which exists already.
--
-- Verify afterwards:
--   select id, public, file_size_limit, allowed_mime_types from storage.buckets where id = 'show-covers';
--   -- EXPECT: show-covers | t | 52428800 | {image/jpeg,image/png,image/webp,image/heic,image/heif,video/mp4,video/quicktime,video/webm,video/3gpp,video/x-m4v}
--   select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects' and (qual ilike '%show-covers%' or with_check ilike '%show-covers%');
--   -- EXPECT: 0

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'show-covers', 'show-covers', true, 52428800,
  array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'video/mp4', 'video/quicktime', 'video/webm', 'video/3gpp', 'video/x-m4v']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

do $$
begin
  if not exists (select 1 from storage.buckets where id = 'show-covers' and public and file_size_limit = 52428800) then
    raise exception 'storage bucket "show-covers" was not created as expected';
  end if;
end $$;

notify pgrst, 'reload schema';

-- Rollback for 20261130120000_storage_buckets.sql
--
-- Deliberately removes nothing.
--
-- A bucket holds artists' files. On production and the pilot both
-- buckets existed before the migration and it changed nothing there, so
-- "undoing" it by deleting them would destroy data the migration never
-- created. Supabase also refuses direct deletes from the storage tables,
-- for the same reason.
--
-- To remove a bucket this migration did create (staging only): empty it
-- and delete it in the dashboard, Storage -> the bucket -> Delete bucket.
do $$
begin
  raise notice 'storage buckets are left in place; see the comment in this file';
end $$;

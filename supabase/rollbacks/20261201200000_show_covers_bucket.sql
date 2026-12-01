-- Rollback for 20261201200000_show_covers_bucket.sql
--
-- Shows stop pointing at covers first, so no show is left with an
-- address that no longer answers. Then the bucket's row is removed.
--
-- The files themselves are NOT deleted here: Supabase does not allow
-- rows in storage.objects to be deleted with SQL (it protects the files
-- behind them), and a bucket with files in it cannot be removed. If any
-- cover has been uploaded, empty the bucket first in the dashboard
-- (Storage > show-covers > select all > Delete), then run this.
update shows set cover_url = null where cover_url like '%/storage/v1/object/public/show-covers/%';

-- Newer Supabase projects refuse a direct delete from storage tables
-- ("use the Storage API instead"). If this line is refused, the update
-- above has still run: remove the bucket in the dashboard (Storage >
-- show-covers > Delete bucket) and the rollback is complete.
delete from storage.buckets where id = 'show-covers';

notify pgrst, 'reload schema';

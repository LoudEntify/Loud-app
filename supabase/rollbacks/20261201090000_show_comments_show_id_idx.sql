-- Rollback for 20261201090000_show_comments_show_id_idx.sql
drop index if exists show_comments_show_id_id_idx;
notify pgrst, 'reload schema';

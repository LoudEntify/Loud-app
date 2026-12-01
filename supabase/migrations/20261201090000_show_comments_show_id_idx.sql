-- An index for the question every viewer's chat asks.
--
-- WHY
-- The chat poll is: "comments on this show with an id greater than N,
-- newest first, at most sixty" (app/api/viewer/comments/route.js). The
-- table had indexes on (show_id, created_at) and (show_id, client_ts)
-- and none on (show_id, id), so Postgres answered by walking every
-- comment the show has ever had and discarding the ones already seen.
-- That cost grows with the length of the chat: fine at a pilot's two
-- hundred comments, not at a busy show's fifty thousand, and it is the
-- most-asked question in the product.
--
-- With this index the same query reads only the new comments.
--
-- WHAT
-- One index. No column, constraint, policy or data changes. Checked on
-- staging before writing (1 Dec 2026): show_comments has id (bigint,
-- primary key) and show_id; no index on the pair.
--
-- Not created CONCURRENTLY: migrations run inside a transaction, where
-- that is not allowed, and the table is small today. If this is ever
-- re-run against a large table, build it concurrently by hand first and
-- this statement becomes a no-op.
--
-- ROLLBACK: supabase/rollbacks/20261201090000_show_comments_show_id_idx.sql

create index if not exists show_comments_show_id_id_idx on show_comments (show_id, id);

-- Verification: the index exists and is on the two columns, in order.
do $$
begin
  if not exists (
    select 1 from pg_indexes
    where schemaname = 'public' and tablename = 'show_comments'
      and indexname = 'show_comments_show_id_id_idx'
      and indexdef like '%(show_id, id)%'
  ) then
    raise exception 'show_comments_show_id_id_idx was not created on (show_id, id)';
  end if;
end $$;

notify pgrst, 'reload schema';

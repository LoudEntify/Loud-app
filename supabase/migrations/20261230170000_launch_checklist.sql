-- 20261230170000_launch_checklist.sql
--
-- The database's share of docs/LAUNCH_CHECKLIST.md (Korey, 30 Dec 2026:
-- "32 prompts before real users arrive").
--
--   Point 3   an index on every foreign key that had none (29 of them)
--   Point 15  a rate limit every server shares (table + one function)
--   Point 18  the functions Supabase's own check flags are pinned to the
--             schemas they already use, and two trigger functions can no
--             longer be called from a browser
--
-- Read on staging before writing, 30 Dec (Supabase's advisors, read-only):
--   * "Unindexed foreign keys": 29. The same 29 the local copy gives.
--   * "Function Search Path Mutable": 7 trigger functions, none of them
--     SECURITY DEFINER. Pinned to the path they resolve against today
--     (public, audit, extensions), so nothing they call moves.
--   * "Public Can Execute SECURITY DEFINER Function": log_consent_change()
--     and rls_auto_enable() are trigger functions; nothing calls them by
--     name. EXECUTE is revoked from anon, authenticated and public. A
--     trigger does not need it to fire. my_organisation_ids() is left
--     alone: row-level-security policies call it as the signed-in user.
--   * "Duplicate Index": show_slots has (show_id, slot) three times: its
--     primary key and two more. Both extras go. The primary key is what
--     "on conflict (show_id, slot)" uses.
--   * "Security Definer View": public.public_profiles. Left as it is, on
--     purpose: it is how anybody reads an artist's public columns while
--     profiles itself stays owner-only (docs/SECURITY_AUDIT_2026-08-28.md).
--
-- Every statement is safe to run twice. Nothing reads or rewrites a row.
-- Rollback: supabase/rollbacks/20261230170000_launch_checklist.sql

-- ── Point 3: foreign keys with no index ─────────────────────────
create index if not exists broadcasts_channel_user_id_fk_idx on public.broadcasts (channel_user_id);
create index if not exists clips_recording_id_fk_idx on public.clips (recording_id);
create index if not exists clips_show_id_fk_idx on public.clips (show_id);
create index if not exists cue_sheets_artist_id_fk_idx on public.cue_sheets (artist_id);
create index if not exists director_cue_versions_session_id_fk_idx on public.director_cue_versions (session_id);
create index if not exists director_feedback_artist_id_fk_idx on public.director_feedback (artist_id);
create index if not exists director_feedback_session_id_fk_idx on public.director_feedback (session_id);
create index if not exists kit_check_results_artist_id_fk_idx on public.kit_check_results (artist_id);
create index if not exists ledger_accounts_owner_user_id_fk_idx on public.ledger_accounts (owner_user_id);
create index if not exists participants_show_id_fk_idx on public.participants (show_id);
create index if not exists prompt_responses_show_id_fk_idx on public.prompt_responses (show_id);
create index if not exists prompt_responses_user_id_fk_idx on public.prompt_responses (user_id);
create index if not exists recordings_show_id_fk_idx on public.recordings (show_id);
create index if not exists room_events_show_id_fk_idx on public.room_events (show_id);
create index if not exists set_list_items_cue_sheet_id_fk_idx on public.set_list_items (cue_sheet_id);
create index if not exists show_comments_deleted_by_fk_idx on public.show_comments (deleted_by);
create index if not exists show_comments_user_id_fk_idx on public.show_comments (user_id);
create index if not exists show_insights_artist_id_fk_idx on public.show_insights (artist_id);
create index if not exists show_moderators_added_by_fk_idx on public.show_moderators (added_by);
create index if not exists show_moderators_user_id_fk_idx on public.show_moderators (user_id);
create index if not exists show_prompts_created_by_fk_idx on public.show_prompts (created_by);
create index if not exists show_reminders_show_id_fk_idx on public.show_reminders (show_id);
create index if not exists show_session_state_artist_id_fk_idx on public.show_session_state (artist_id);
create index if not exists show_session_state_cue_sheet_id_fk_idx on public.show_session_state (cue_sheet_id);
create index if not exists show_session_state_set_list_id_fk_idx on public.show_session_state (set_list_id);
create index if not exists shows_place_id_fk_idx on public.shows (place_id);
create index if not exists site_messages_user_id_fk_idx on public.site_messages (user_id);
create index if not exists viewer_sessions_user_id_fk_idx on public.viewer_sessions (user_id);
create index if not exists wallet_transactions_system_account_fk_idx on public.wallet_transactions (system_account);

-- the same two columns indexed three times
drop index if exists public.show_slots_show_slot_idx;
drop index if exists public.show_slots_show_idx;

-- ── Point 18: pin the search path of the flagged functions ──────
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname, p.proname) in (('audit', 'compute_row_hash'), ('audit', 'audit_log_append_only'),
          ('public', 'wallet_transactions_append_only'), ('public', 'show_session_state_touch'), ('public', 'set_lists_touch'),
          ('public', 'wallet_transactions_check_double_entry'), ('public', 'director_append_only'))
  loop
    execute format('alter function %s set search_path = public, audit, extensions, pg_temp', f.sig);
  end loop;
  -- trigger functions nobody calls by name: not callable from a browser
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('log_consent_change', 'rls_auto_enable')
      and p.prorettype in ('trigger'::regtype, 'event_trigger'::regtype)
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;

-- ── Point 15: a rate limit every server shares ──────────────────
-- One row per (who and what, window). lib/rateLimit.js sharedRateLimit.
-- Service role only: row-level security on, no policy, no grants.
create table if not exists public.api_rate_limits (
  bucket text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (bucket, window_start)
);
alter table public.api_rate_limits enable row level security;
revoke all on public.api_rate_limits from anon, authenticated;
create index if not exists api_rate_limits_window_idx on public.api_rate_limits (window_start);
comment on table public.api_rate_limits is
  'Counters for the shared API rate limit (lib/rateLimit.js). A bucket names a limit and a user id or an address. Rows older than a day are deleted by rate_limit_hit itself.';

create or replace function public.rate_limit_hit(p_bucket text, p_limit integer, p_window_seconds integer)
returns boolean
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  w timestamptz := to_timestamp(floor(extract(epoch from now()) / greatest(p_window_seconds, 1)) * greatest(p_window_seconds, 1));
  n integer;
begin
  insert into public.api_rate_limits (bucket, window_start, hits) values (left(p_bucket, 200), w, 1)
  on conflict (bucket, window_start) do update set hits = public.api_rate_limits.hits + 1
  returning hits into n;
  -- Old windows are swept here, now and then, so nothing else has to remember to.
  if random() < 0.02 then
    delete from public.api_rate_limits where window_start < now() - interval '1 day';
  end if;
  return n <= p_limit;
end $$;
revoke all on function public.rate_limit_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, integer, integer) to service_role;

notify pgrst, 'reload schema';

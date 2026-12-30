-- Rollback for 20261230170000_launch_checklist.sql
-- The rate limit goes; lib/rateLimit.js then counts in memory, which is
-- what it did before. The indexes are dropped. The search paths and the
-- two revokes are left: undoing them would only reopen what was closed.
drop function if exists public.rate_limit_hit(text, integer, integer);
drop table if exists public.api_rate_limits;
drop index if exists public.broadcasts_channel_user_id_fk_idx, public.clips_recording_id_fk_idx, public.clips_show_id_fk_idx, public.cue_sheets_artist_id_fk_idx,
  public.director_cue_versions_session_id_fk_idx, public.director_feedback_artist_id_fk_idx, public.director_feedback_session_id_fk_idx,
  public.kit_check_results_artist_id_fk_idx, public.ledger_accounts_owner_user_id_fk_idx, public.participants_show_id_fk_idx,
  public.prompt_responses_show_id_fk_idx, public.prompt_responses_user_id_fk_idx, public.recordings_show_id_fk_idx, public.room_events_show_id_fk_idx,
  public.set_list_items_cue_sheet_id_fk_idx, public.show_comments_deleted_by_fk_idx, public.show_comments_user_id_fk_idx, public.show_insights_artist_id_fk_idx,
  public.show_moderators_added_by_fk_idx, public.show_moderators_user_id_fk_idx, public.show_prompts_created_by_fk_idx, public.show_reminders_show_id_fk_idx,
  public.show_session_state_artist_id_fk_idx, public.show_session_state_cue_sheet_id_fk_idx, public.show_session_state_set_list_id_fk_idx,
  public.shows_place_id_fk_idx, public.site_messages_user_id_fk_idx, public.viewer_sessions_user_id_fk_idx, public.wallet_transactions_system_account_fk_idx;
create unique index if not exists show_slots_show_slot_idx on public.show_slots (show_id, slot);
create index if not exists show_slots_show_idx on public.show_slots (show_id, slot);
notify pgrst, 'reload schema';

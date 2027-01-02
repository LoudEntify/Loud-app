-- Direct messages between two accounts (2 Jan 2027), blocks, reports and
-- the addresses phones are notified at.
--
-- Writing goes through the server only (rate limit, blocks, length). A
-- person reads the messages they sent or received, and nothing else.

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users (id) on delete cascade,
  recipient_id uuid not null references auth.users (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  check (sender_id <> recipient_id)
);
create index if not exists messages_recipient_idx on public.messages (recipient_id, created_at desc);
create index if not exists messages_sender_idx on public.messages (sender_id, created_at desc);
create index if not exists messages_unread_idx on public.messages (recipient_id) where read_at is null;
alter table public.messages enable row level security;
revoke all on public.messages from anon, authenticated;
grant select on public.messages to authenticated;
drop policy if exists messages_read_own on public.messages;
create policy messages_read_own on public.messages for select to authenticated
  using (auth.uid() = sender_id or auth.uid() = recipient_id);

create table if not exists public.message_blocks (
  blocker_id uuid not null references auth.users (id) on delete cascade,
  blocked_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id)
);
create index if not exists message_blocks_blocked_idx on public.message_blocks (blocked_id);
alter table public.message_blocks enable row level security;
revoke all on public.message_blocks from anon, authenticated;
grant select on public.message_blocks to authenticated;
drop policy if exists message_blocks_read_own on public.message_blocks;
create policy message_blocks_read_own on public.message_blocks for select to authenticated
  using (auth.uid() = blocker_id);

create table if not exists public.message_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users (id) on delete cascade,
  reported_id uuid not null references auth.users (id) on delete cascade,
  message_id uuid references public.messages (id) on delete set null,
  body text,
  created_at timestamptz not null default now()
);
create index if not exists message_reports_reporter_idx on public.message_reports (reporter_id);
create index if not exists message_reports_reported_idx on public.message_reports (reported_id);
create index if not exists message_reports_message_idx on public.message_reports (message_id);
alter table public.message_reports enable row level security;
revoke all on public.message_reports from anon, authenticated;

create table if not exists public.push_tokens (
  token text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  platform text not null default 'android',
  updated_at timestamptz not null default now()
);
create index if not exists push_tokens_user_idx on public.push_tokens (user_id);
alter table public.push_tokens enable row level security;
revoke all on public.push_tokens from anon, authenticated;

insert into schema_data_classification (table_name, column_name, classification, lawful_basis, retention, exportable, erasable, notes) values
  ('messages', 'body', 'personal', 'contract', 'until either account is deleted', true, true, 'read only by the two people in it'),
  ('message_blocks', 'blocked_id', 'personal', 'legitimate_interests', 'until unblocked', true, true, null),
  ('message_reports', 'body', 'personal', 'legitimate_interests', '12 months', false, false, 'copy of the reported message, for review'),
  ('push_tokens', 'token', 'personal', 'contract', 'until sign-out or closure', false, true, null)
on conflict (table_name, column_name) do nothing;

notify pgrst, 'reload schema';

-- Verify (expect rowsecurity true four times):
--   select relname, relrowsecurity from pg_class where relname in ('messages','message_blocks','message_reports','push_tokens');

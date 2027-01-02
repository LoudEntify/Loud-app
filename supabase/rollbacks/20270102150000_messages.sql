-- Rollback of 20270102150000_messages.sql. Deletes the messages.
delete from schema_data_classification where table_name in ('messages','message_blocks','message_reports','push_tokens');
drop table if exists public.push_tokens;
drop table if exists public.message_reports;
drop table if exists public.message_blocks;
drop table if exists public.messages;
notify pgrst, 'reload schema';

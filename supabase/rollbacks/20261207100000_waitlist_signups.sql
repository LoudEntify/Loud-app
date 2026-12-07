-- Rollback for 20261207100000_waitlist_signups.sql.
--
-- Drops the waitlist and what the classification table says about it.
-- EVERY SIGN-UP IS LOST: rehearse against a copy, and export the rows
-- first if anyone has joined (they agreed to be told about launch, and
-- that promise is kept from the export). The early access page then
-- answers "Something went wrong" to a sign-up and shows no counts; the
-- rest of the site is unaffected.

delete from schema_data_classification where table_name = 'waitlist_signups';
drop table if exists public.waitlist_signups;

notify pgrst, 'reload schema';

-- shows.delivery may be 'loudentify-live'.
--
-- Korey, 1 Dec: "We need to decouple YouTube for viewers for now. Not
-- delete. Just decouple and let viewers watch live through Loudentify."
--
-- A show's delivery says where viewers watch from. Until now the column
-- allowed 'youtube', 'loudentify-llhls' (planned, not built) and
-- 'fixture' (tests). Watching in the show's own room is a fourth kind
-- (lib/delivery.js), and new shows are booked with it while YouTube is
-- switched off.
--
-- This only widens the list of allowed values. No row is changed: shows
-- already booked keep 'youtube' on their row, and the server hands
-- viewers the right kind for them while the switch is off.
--
-- Checked before writing: the constraint is named shows_delivery_check
-- (20261002010000_phase2_shows_delivery.sql), it is the only constraint
-- on the column, and the column is text.
--
-- Verify afterwards:
--   select pg_get_constraintdef(oid) from pg_constraint where conname = 'shows_delivery_check';
--   -- EXPECT: ... ARRAY['youtube', 'loudentify-llhls', 'loudentify-live', 'fixture'] ...

alter table shows drop constraint if exists shows_delivery_check;
alter table shows add constraint shows_delivery_check
  check (delivery in ('youtube', 'loudentify-llhls', 'loudentify-live', 'fixture'));

notify pgrst, 'reload schema';

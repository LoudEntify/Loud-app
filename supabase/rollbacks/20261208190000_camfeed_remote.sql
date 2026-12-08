-- Rollback for 20261208190000_camfeed_remote.sql.
--
-- Drops the two columns. What is lost: any camera setting a controller
-- had asked for and the phones' last reports. Nothing else reads them;
-- a phone that finds no `remote` in its check-in carries on with the
-- settings it has, and the board shows no controls for it.
--
-- Deploy the previous build first, or the routes will ask for columns
-- that are not there (they treat that as "not supported" and carry on,
-- but the order is still the safe one).

alter table public.camfeed_pairings drop column if exists remote;
alter table public.camfeed_pairings drop column if exists device_state;

notify pgrst, 'reload schema';

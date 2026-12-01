-- Rollback for 20261201180000_shows_delivery_loudentify_live.sql
--
-- Puts the list of allowed deliveries back to the three it was. Any
-- show booked as 'loudentify-live' in the meantime has to become
-- something the old list allows first, or the constraint cannot be put
-- back. 'youtube' is what those shows would have been booked as before,
-- so that is what they become. Nothing else about a show is touched.
update shows set delivery = 'youtube' where delivery = 'loudentify-live';

alter table shows drop constraint if exists shows_delivery_check;
alter table shows add constraint shows_delivery_check
  check (delivery in ('youtube', 'loudentify-llhls', 'fixture'));

notify pgrst, 'reload schema';

-- camfeed_pairings.remote and .device_state: a paired camera, set from
-- the controller.
--
-- Korey, 8 Dec: "see if the automated cuts and manual overrides work
-- smoothly including the control of the mobile device from the desktop."
-- And 7 Dec: the browser "should be able to pair, sync and control every
-- paired device."
--
-- A phone paired as a camera has its own zoom, lens (front or back),
-- mirror and turn. Until now they could only be changed on that phone.
-- Two columns let the controller change them and see them:
--
--   remote        what the controller has asked for:
--                 { seq, zoom, facing, flip, turned }
--                 written by POST /api/camfeed/pair { action: 'control' }
--                 after checking the caller made this pairing. `seq`
--                 goes up by one with every change, so the phone applies
--                 each change once.
--   device_state  what the phone last said it is doing:
--                 { zoom, facing, flip, turned, limits: { min, max }, seq }
--                 written by POST /api/camfeed/session, the check-in the
--                 phone already makes every few seconds, and only when
--                 it differs from what is stored.
--
-- The phone reads `remote` from the same check-in. No new connection and
-- no new route; lib/cameraRemote.js has the rules both ends use.
--
-- Null means "nothing has been asked" and "the phone has not said".
-- No row is changed by this migration.
--
-- Checked before writing (staging, 8 Dec):
--   camfeed_pairings.id is uuid; the table has no column called remote
--   or device_state; row-level security is ON and the table has no
--   policies, so anon and authenticated read and write nothing and only
--   the service role (the two routes above) reaches it. That is what
--   these columns need, so nothing here adds a policy.
--
-- Verify afterwards:
--   select column_name, data_type, is_nullable from information_schema.columns
--    where table_schema = 'public' and table_name = 'camfeed_pairings'
--      and column_name in ('remote', 'device_state') order by 1;
--   -- EXPECT: device_state | jsonb | YES ; remote | jsonb | YES
--   select relrowsecurity from pg_class where oid = 'public.camfeed_pairings'::regclass;
--   -- EXPECT: true
--   select count(*) from pg_policies where schemaname = 'public' and tablename = 'camfeed_pairings';
--   -- EXPECT: 0 (unchanged)
--   select count(*) from camfeed_pairings where remote is not null or device_state is not null;
--   -- EXPECT: 0 straight after applying

alter table public.camfeed_pairings add column if not exists remote jsonb;
alter table public.camfeed_pairings add column if not exists device_state jsonb;

comment on column public.camfeed_pairings.remote is
  'What the controller has asked this camera to do: { seq, zoom, facing, flip, turned }. Written by POST /api/camfeed/pair action control (lib/cameraRemote.js). Null until something is asked.';
comment on column public.camfeed_pairings.device_state is
  'What the phone last reported: { zoom, facing, flip, turned, limits, seq }. Written by POST /api/camfeed/session when it changes. Null until the phone says.';

notify pgrst, 'reload schema';

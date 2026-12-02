-- shows.program: what is on air, kept by the server.
--
-- Korey, 2 Dec: "Manual controls does not work on mobile or desktop."
-- and "Changing looks for camera feeds did not work."
--
-- Which camera is on air used to live on the artist's phone and reach
-- the server only through the console's heartbeat. With the console open
-- on two devices each heartbeat overwrote the other's, and a look chosen
-- for a camera had nowhere to be kept at all (lib/program.js has the
-- full account). This column is where it is kept now:
--
--   { cut, mode, looks: { main, side, close }, transition, seq, cutSeq, at, by }
--
-- It is written only by POST /api/artist/shows/:id/program, with the
-- service role, after checking the caller owns the show. The server
-- copies it to the show's LiveKit room, which is where screens read it.
--
-- Null means "nothing has been changed yet": the main camera, cut to,
-- with the show's own look. No row is changed by this migration.
--
-- Checked before writing (staging, 2 Dec):
--   shows.id is uuid; shows has no column called program;
--   shows.look is jsonb and nullable, which this sits beside;
--   policies on shows: read_shows (using true), update_shows (owner),
--   insert_shows. Nothing here needs a new policy: what is on air is as
--   public as the show, and the owner may already update their own row.
--
-- Verify afterwards:
--   select data_type, is_nullable from information_schema.columns
--    where table_schema = 'public' and table_name = 'shows' and column_name = 'program';
--   -- EXPECT: jsonb | YES
--   select count(*) from shows where program is not null;
--   -- EXPECT: 0 straight after applying

alter table public.shows add column if not exists program jsonb;

comment on column public.shows.program is
  'What is on air: camera, who is choosing, the look on each camera, the transition. Written by POST /api/artist/shows/:id/program (lib/program.js). Null until first changed.';

notify pgrst, 'reload schema';

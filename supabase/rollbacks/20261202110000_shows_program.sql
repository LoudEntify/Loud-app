-- Rollback for 20261202110000_shows_program.sql.
--
-- Drops the column. Every show goes back to "the main camera, cut to":
-- the server treats a missing programme as that (lib/program.js
-- normaliseProgram), and the routes that read the column tolerate it
-- not being there. Any look set on a single camera is lost; the show's
-- own look (shows.look) is not touched.

alter table public.shows drop column if exists program;

notify pgrst, 'reload schema';

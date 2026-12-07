// lib/dashboardLinks.js — where the dashboards lead, on staging.
//
// The dashboards are the live site's (components/AccountDashboard.jsx,
// ArtistWorkspace.jsx, FanWorkspace.jsx, copied from `main`). The live
// site's links go to the pilot's pages: its kit check, its schedule
// form, its live page. Staging has its own, newer, working versions of
// each (the six-step kit check, booking, the show page). A dashboard
// that led to the pilot's pages would lead to things that do not work
// here, so each link goes to the staging page that does the same job.
// Pure, so the components and the tests read the same answers.

/** The live site's address -> staging's page for the same job. */
export const STAGING_FOR = Object.freeze({
  '/kit-check': '/artist/kit-check',
  '/schedule': '/artist/schedule',
});

/** Where "Schedule a performance" goes when the artist has nothing booked: straight to booking one. */
export const BOOK_A_SHOW = '/artist/create';

export const onStaging = (href) => STAGING_FOR[href] || href;
/** Staging's kit check and schedule, by name, for the components (tests/pilot-journey.test.mjs forbids the pilot's addresses in them, even as a key). */
export const KIT_CHECK = STAGING_FOR['/kit-check'];
export const SCHEDULE = STAGING_FOR['/schedule'];

/** An artist's own show: its console once it can be opened, its page before that. */
export function artistShowHref(show) {
  return show && show.id ? `/artist/console/${show.id}` : SCHEDULE;
}

/**
 * The artist's shows that are still to come or still on, soonest first.
 * `rows` is GET /api/artist/shows (newest first, ended ones included).
 */
export function upcomingOwnShows(rows = [], { now = Date.now(), limit = 5 } = {}) {
  return (Array.isArray(rows) ? rows : [])
    .filter((s) => s && s.id && s.state !== 'ended' && !s.actual_ended_at && !s.cancelled_at)
    .filter((s) => {
      const start = Date.parse(s.slated_at);
      // A show that has been started is on until it is ended, however long ago it was booked for.
      return s.actual_started_at || (Number.isFinite(start) && start + (s.duration_minutes || 60) * 60000 > now);
    })
    .sort((a, b) => Date.parse(a.slated_at) - Date.parse(b.slated_at))
    .slice(0, limit);
}

const who = (s) => (s.performance_mode === 'versus'
  ? `${s.artist?.display_name || 'Artist A'} vs ${s.artist_b?.display_name || 'Artist B'}`
  : s.artist?.display_name || 'An artist');

/**
 * The fan's front row: shows from the artists they follow, as the rows
 * the live site's fan dashboard draws. `feed` is GET
 * /api/viewer/live?filter=following ({ liveNow, soon, upcoming }).
 */
export function fanRows(feed, { limit = 4 } = {}) {
  const row = (s, live) => ({
    id: s.id,
    title: s.title || who(s),
    subtitle: live ? `${who(s)} · live now` : `${who(s)} · ${new Date(s.slated_at).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`,
    href: live ? `/show/${s.id}` : `/s/${s.id}`,
  });
  const live = (feed?.liveNow || []).filter((s) => s && s.id).map((s) => row(s, true));
  const upcoming = [...(feed?.soon || []), ...(feed?.upcoming || [])].filter((s) => s && s.id).slice(0, limit).map((s) => row(s, false));
  return { live, upcoming };
}

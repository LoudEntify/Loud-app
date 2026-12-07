// lib/site/homeLive.js — the shows that are on, as a row on the homepage.
//
// The homepage is the live site's (app/page.js says where it came
// from). Its Discover section is rows of cards. When something is
// really on, or about to be, those shows are the first row, in the same
// card. This turns the public schedule into that row. Pure, so the page
// and the tests read the same answer.

/** How many shows the row holds. A row, not a schedule: the schedule is /whats-on. */
export const HOME_LIVE_MAX = 8;

const minutesUntil = (iso, now) => Math.max(0, Math.round((Date.parse(iso) - now) / 60000));

/**
 * @param rows  the public schedule: [{ id, title, who, genre, cover_url, performance_mode, derived_state, slated_at, viewers }]
 * @returns a collection for ExperienceCarousel, or null when nothing is on or about to be
 */
export function liveCollection(rows = [], { now = Date.now() } = {}) {
  const list = (Array.isArray(rows) ? rows : []).filter((s) => s && s.id);
  const live = list.filter((s) => s.derived_state === 'live');
  const soon = list.filter((s) => s.derived_state !== 'live');
  const shows = [...live, ...soon].slice(0, HOME_LIVE_MAX);
  if (!shows.length) return null;
  return {
    title: live.length ? 'Live Right Now' : 'Starting Soon',
    subtitle: live.length ? 'On stage this minute. Walk in.' : 'Doors are about to open.',
    eyebrow: live.length ? 'NOW / ON LOUDENTIFY' : 'NEXT / ON LOUDENTIFY',
    footer: { href: '/whats-on', label: 'See everything that is on' },
    items: shows.map((s) => {
      const isLive = s.derived_state === 'live';
      const mins = minutesUntil(s.slated_at, now);
      return {
        key: s.id,
        title: s.who || s.title || 'Live show',
        category: [s.title && s.who ? s.title : null, s.genre].filter(Boolean).join(' · ').toUpperCase() || 'LIVE MUSIC',
        tag: isLive ? 'LIVE' : mins <= 0 ? 'STARTING' : `IN ${mins} MIN`,
        state: isLive ? 'live' : 'soon',
        // A picture cover is shown; a video cover is not played on the
        // homepage (a row of playing videos on the one page everybody
        // loads), so the card falls back to the page's own artwork.
        image: typeof s.cover_url === 'string' && /\.(jpe?g|png|webp|avif)(\?|$)/i.test(s.cover_url) ? s.cover_url : null,
        art: s.performance_mode === 'versus' ? 'stage' : 'mic',
        href: isLive ? `/show/${s.id}` : `/s/${s.id}`,
        cta: isLive ? 'Watch now' : 'See the show',
        label: `${s.who || s.title || 'Live show'}, ${isLive ? 'live now' : mins <= 0 ? 'starting' : `starts in ${mins} minutes`}`,
        viewers: isLive && typeof s.viewers === 'number' ? s.viewers : null,
      };
    }),
  };
}

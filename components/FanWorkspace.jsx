'use client';

// components/FanWorkspace.jsx — the fan's part of the dashboard.
//
// The live site's (`main` at 67c0893), copied: the same layout and
// words. What it shows comes from staging: the shows of the artists this
// fan follows (GET /api/viewer/live?filter=following), and each row
// opens the show on Loudentify. The live site's rows open the pilot's
// live page, and it writes the fan's reminders from the browser; here
// reminders are the server's job (show_reminders), so that is not done.

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '../lib/viewerApi';
import { getSession } from '../lib/supabaseAuth';
import { fetchFollowedArtistIds } from '../lib/follows';
import { fanRows } from '../lib/dashboardLinks';
import styles from '../styles/AccountDashboard.module.css';

function ShowRow({ show, live }) {
  return (
    <Link href={show.href} className={styles.fanShowRow}>
      <span className={live ? styles.liveDot : styles.upcomingDot} aria-hidden="true" />
      <span className={styles.fanShowCopy}>
        <strong>{show.title}</strong>
        <small>{show.subtitle}</small>
      </span>
      <span className={live ? styles.liveTag : styles.upcomingTag}>{live ? 'WATCH LIVE' : 'VIEW SHOW'}</span>
    </Link>
  );
}

export default function FanWorkspace({ userId }) {
  const [state, setState] = useState({ loading: true, live: [], upcoming: [], follows: 0 });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // One question to the server, which already knows who this fan
      // follows, where the live site read two lists and filtered them
      // in the browser.
      const session = await getSession().catch(() => null);
      const [{ ids }, feed] = await Promise.all([
        fetchFollowedArtistIds(userId).catch(() => ({ ids: new Set() })),
        api('/api/viewer/live?filter=following', { accessToken: session?.access_token }),
      ]);
      if (cancelled) return;
      const rows = fanRows(feed.ok ? feed.data : null);
      setState({ loading: false, live: rows.live, upcoming: rows.upcoming, follows: ids?.size || 0 });
    })();
    return () => { cancelled = true; };
  }, [userId]);

  return (
    <section className={styles.fanWorkspace} aria-labelledby="fan-front-row">
      <div className={styles.fanWorkspaceHeader}>
        <div>
          <span className={styles.eyebrow}>YOUR MUSIC</span>
          <h2 id="fan-front-row">Your front row.</h2>
        </div>
        <Link href="/discover">Discover artists →</Link>
      </div>

      {state.loading ? (
        <p className={styles.fanStatus} role="status">Checking who is playing…</p>
      ) : state.live.length > 0 || state.upcoming.length > 0 ? (
        <div className={styles.fanShowList}>
          {state.live.map((show) => <ShowRow key={show.id} show={show} live />)}
          {state.upcoming.map((show) => <ShowRow key={show.id} show={show} />)}
        </div>
      ) : (
        <div className={styles.fanEmpty}>
          <strong>{state.follows ? 'Nothing scheduled from your artists yet.' : 'Your front row is waiting.'}</strong>
          <p>{state.follows ? 'When an artist you follow schedules or starts a show, it appears here.' : 'Follow artists you love and their live and upcoming shows will appear here automatically.'}</p>
          <Link href="/discover">{state.follows ? 'Explore more artists' : 'Find artists to follow'} →</Link>
        </div>
      )}
    </section>
  );
}

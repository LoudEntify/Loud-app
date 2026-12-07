'use client';

// components/ArtistWorkspace.jsx — the artist's part of the dashboard.
//
// The live site's (`main` at 67c0893), copied, with what staging needs:
//   - The artist's shows come from the server (GET /api/artist/shows),
//     which checks who is asking. The live site reads the table from the
//     browser.
//   - A show on the calendar opens that show (its console), where the
//     live site sent every show to the pilot's kit check.
//   - The other links go to staging's pages (lib/dashboardLinks.js).
//   - The live site's "Connect YouTube" card is not here. YouTube is
//     wired and switched off while shows go out on Loudentify
//     (DECISIONS, 7 Dec); it comes back with it.

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '../lib/viewerApi';
import { KIT_CHECK, SCHEDULE, BOOK_A_SHOW, artistShowHref, upcomingOwnShows } from '../lib/dashboardLinks';
import InvitedShows from './InvitedShows';
import styles from '../styles/AccountDashboard.module.css';

export default function ArtistWorkspace({ profile, accessToken }) {
  const [shows, setShows] = useState(null);
  const [unavailable, setUnavailable] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    setUnavailable(false);
    setShows(null);
    (async () => {
      try {
        // Through the server, which checks who is asking, and not from
        // the browser straight to the table as on the live site.
        const res = await api('/api/artist/shows', { accessToken });
        if (!alive) return;
        if (!res.ok) { setUnavailable(true); return; }
        setShows(upcomingOwnShows(res.data?.shows));
      } catch { if (alive) setUnavailable(true); }
    })();
    return () => { alive = false; };
  }, [profile.id, accessToken, attempt]);

  const checks = [
    { title: 'Make your profile yours', detail: 'Your name, handle and account details.', complete: !!(profile.display_name && profile.username && profile.country), href: '/settings', action: 'Edit profile' },
    { title: 'Introduce your sound', detail: 'Add a short bio and the genres you perform.', complete: !!(profile.bio?.trim() && profile.genres?.length), href: '/settings', action: 'Add your sound' },
  ];
  const completed = checks.filter(check => check.complete).length;

  return <div className={styles.workspace}>
    <InvitedShows accessToken={accessToken} className={styles.invitedPanel} />
    <section className={styles.setupPanel} aria-labelledby="artist-setup-title">
      <div className={styles.panelHeader}><div><span className={styles.eyebrow}>YOUR FIRST STEPS</span><h2 id="artist-setup-title">Get ready for your stage.</h2></div><span className={styles.setupCount}>{completed}/{checks.length}</span></div>
      <progress className={styles.setupProgress} value={completed} max={checks.length} aria-label="Artist profile setup" />
      {checks.map(check => <div className={styles.setupStep} key={check.title}><span className={`${styles.stepIcon} ${check.complete ? styles.stepComplete : ''}`} aria-label={check.complete ? 'Complete' : 'To do'}>{check.complete ? '✓' : '○'}</span><div><h3>{check.title}</h3><p>{check.detail}</p></div><Link href={check.href}>{check.complete ? 'Edit' : check.action} <span aria-hidden="true">↗</span></Link></div>)}
      <div className={styles.kitStep}><span aria-hidden="true">♫</span><div><h3>Camera. Sound. Ready.</h3><p>Check your equipment and practise before a performance.</p></div><Link href={KIT_CHECK}>Open kit check ↗</Link></div>
    </section>
    <section className={styles.showPanel} aria-labelledby="artist-shows-title">
      <span className={styles.eyebrow}>ON YOUR CALENDAR</span><h2 id="artist-shows-title">Your next performance.</h2>
      {unavailable ? <><p role="status">Your scheduled shows aren’t available right now. You can still finish your profile and check your equipment.</p><button className={styles.retry} type="button" onClick={() => setAttempt(value => value + 1)}>Try again</button></> : !shows ? <p role="status">Loading your performances…</p> : shows.length === 0 ? <><span className={styles.calendarIcon} aria-hidden="true">▦</span><h3>Your stage is ready when you are.</h3><p>No upcoming performances yet. Choose a date, format and duration to put your next show on the calendar.</p><Link href={BOOK_A_SHOW} className={styles.subtleLink}>Schedule a performance →</Link></> : <><ul className={styles.showList}>{shows.map(show => <li key={show.id}><span>{new Date(show.slated_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span><h3>{show.title || 'Your upcoming performance'}</h3><p>{show.performance_mode === 'versus' ? 'Versus performance' : 'Solo performance'} · {show.duration_minutes || 60} minutes</p><Link href={artistShowHref(show)}>Open this show →</Link></li>)}</ul><Link href={SCHEDULE} className={styles.subtleLink}>Manage your schedule →</Link></>}
    </section>
  </div>;
}

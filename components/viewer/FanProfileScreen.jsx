'use client';
// components/viewer/FanProfileScreen.jsx — a fan's own profile, in the app's
// look: who they are, the artists they follow and what those artists have
// on, and the doors to Wallet, Notifications, Settings and out.
//
// 7 Dec 2026: this replaces components/FanProfile.jsx on /profile. That
// file is the live site's (a light panel from the pilot, and some of its
// text is under 4.5 to 1 on its own ground). Inside the live frame it was a
// white card on a dark page. The live site has no dark fan profile to
// copy, so this is drawn the way the artist's own profile beside it is
// (components/artist/OwnerProfileScreen.jsx), with the same classes.
//
// What it shows is real or absent. Shows watched and reactions sent are
// not counted anywhere, so there are no such numbers. The count of artists
// followed is read from the fan's own follows (row-level security lets a
// person read only their own). What those artists have on comes from the
// server (GET /api/viewer/live?filter=following), the same rows the fan's
// dashboard uses.
import { useEffect, useState } from 'react';
import { useSession } from '../../lib/useSession';
import { getSupabase } from '../../lib/supabaseClient';
import { api } from '../../lib/viewerApi';
import { fetchFollowedArtistIds } from '../../lib/follows';
import { fanRows } from '../../lib/dashboardLinks';
import { Skeleton, Empty } from './States';
import { Person, Dots, Chevron } from './Icons';

export const FAN_MENU = Object.freeze([['/wallet', 'Wallet'], ['/messages', 'Messages'], ['/notifications', 'Notifications'], ['/settings', 'Settings'], ['/help', 'Help and legal']]);

export default function FanProfileScreen() {
  const { session, profile, loading } = useSession();
  const [menu, setMenu] = useState(false);
  const [state, setState] = useState({ follows: null, live: [], upcoming: [] });
  useEffect(() => {
    if (!session) return undefined;
    let cancelled = false;
    (async () => {
      const [count, feed] = await Promise.all([
        fetchFollowedArtistIds(session.user.id).then((r) => r.ids?.size || 0, () => 0),
        api('/api/viewer/live?filter=following', { accessToken: session.access_token }).catch(() => ({ ok: false })),
      ]);
      if (cancelled) return;
      const rows = fanRows(feed.ok ? feed.data : null, { limit: 6 });
      setState({ follows: count, live: rows.live, upcoming: rows.upcoming });
    })();
    return () => { cancelled = true; };
  }, [session]);

  if (loading || !profile || state.follows === null) return <div className="v-screen" role="status" aria-label="Loading profile"><Skeleton w={88} h={88} r={44} /><Skeleton w="60%" h={28} /><Skeleton h={64} /></div>;
  const name = profile.display_name || profile.full_name || 'Your profile';
  const shows = [...state.live.map((r) => ({ ...r, live: true })), ...state.upcoming];
  return (
    <div className="v-screen" data-testid="fan-profile">
      <div className="v-row" style={{ justifyContent: 'space-between' }}>
        <span className="v-muted" style={{ fontWeight: 700 }}>{profile.username ? `@${profile.username}` : 'No handle yet'}</span>
        <button aria-label="Menu" aria-expanded={menu} className="v-icon-btn v-btn-ghost-light" onClick={() => setMenu(!menu)}><Dots /></button>
      </div>
      {menu && (
        <div className="v-card-light" role="menu">
          {FAN_MENU.map(([h, l]) => <a key={h} href={h} className="v-list-row" role="menuitem"><span style={{ flex: 1, fontWeight: 700 }}>{l}</span><Chevron /></a>)}
          <button className="v-list-row" role="menuitem" style={{ width: '100%', textAlign: 'left' }} onClick={async () => { await getSupabase().auth.signOut(); window.location.href = '/discover'; }}><span style={{ flex: 1, fontWeight: 700, color: 'var(--v-danger, var(--red))' }}>Log out</span></button>
        </div>
      )}
      <div className="v-col" style={{ alignItems: 'center', gap: 6, textAlign: 'center' }}>
        <span className="v-avatar" style={{ width: 88, height: 88 }}>{profile.avatar_url ? <img src={profile.avatar_url} alt="" loading="lazy" decoding="async" /> : <Person size={40} />}</span>
        <h1 style={{ fontSize: 30, lineHeight: 1 }}>{name}</h1>
        <span className="v-muted">{(profile.genres || []).slice(0, 3).join(' · ') || 'Pick the music you love in Settings'}</span>
        <span data-testid="fan-following"><strong>{state.follows}</strong> {state.follows === 1 ? 'artist followed' : 'artists followed'}</span>
        <div className="v-row" style={{ gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}><a className="v-btn v-btn-ghost-light" href="/settings/account">Edit profile</a><a className="v-btn v-btn-ghost-light" href="/wallet">Wallet</a></div>
      </div>
      <h2 className="v-h2">From artists you follow</h2>
      {shows.length ? (
        <div className="v-card-light" data-testid="fan-shows">
          {shows.map((r) => (
            <a key={r.id} href={r.href} className="v-list-row" style={{ minHeight: 64 }}>
              <span className="v-col" style={{ flex: 1, gap: 2 }}><span style={{ fontWeight: 700 }}>{r.title}</span><span className="v-muted" style={{ fontSize: 14 }}>{r.subtitle}</span></span>
              {r.live ? <span className="v-badge v-badge-live">LIVE</span> : <Chevron />}
            </a>
          ))}
        </div>
      ) : state.follows ? (
        <Empty title="Nothing booked yet" body="The artists you follow have no shows on right now. You will see them here when they do." action="See what is on" actionHref="/live" />
      ) : (
        <Empty title="You are not following anyone yet" body="Follow an artist from their show or their profile and their shows appear here." action="Find artists" actionHref="/discover" />
      )}
    </div>
  );
}

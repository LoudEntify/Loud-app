'use client';
// components/settings/SettingsHubScreen.jsx — Settings on the website.
//
// Korey, 7 Dec 2026: "There should also be a settings navigation and
// button just like we have on the app, only that the web apps should be
// more robust and be able to manage connected device as well."
//
// The same three groups as the phone's Settings (lib/settingsMenu.js).
// The values on the right are read, not guessed: paired devices from the
// pairing route, Direction and Audio from the artist's saved settings. If a read
// fails the row still opens; it just does not say what is set.
//
// States: loading (grey rows), signed out (sent to log in), error (a
// line that the values could not be read, with Try again), success. No
// empty state: the rows are always there.
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from '../../lib/useSession';
import { getSupabase } from '../../lib/supabaseClient';
import { api } from '../../lib/viewerApi';
import { settingsSections, rowValue } from '../../lib/settingsMenu.js';
import { deviceRows, devicesSummary } from '../../lib/pairedDevices.js';
import { readSavedChain, chainLine } from '../../lib/audio/savedChain.js';
import { Skeleton } from '../viewer/States';
import { Chevron } from '../viewer/Icons';

export default function SettingsHubScreen() {
  const router = useRouter();
  const { session, profile, loading, accessToken } = useSession();
  const artist = profile?.role === 'artist';
  const [read, setRead] = useState({ state: 'idle', devices: null, autoDirector: null, audio: null });
  useEffect(() => { if (!loading && !session) router.replace('/login'); }, [loading, session, router]);

  const load = useCallback(async () => {
    if (!artist || !accessToken) return;
    setRead((r) => ({ ...r, state: 'loading' }));
    const [direction, cameras, audio] = await Promise.all([
      api('/api/artist/direction', { accessToken }).catch(() => ({ ok: false })),
      api('/api/camfeed/pair', { method: 'POST', accessToken, body: { action: 'list' } }).catch(() => ({ ok: false })),
      readSavedChain({ accessToken }),
    ]);
    setRead({
      state: !direction.ok && !cameras.ok && !audio ? 'error' : 'ready',
      audio: chainLine(audio),
      autoDirector: direction.ok ? direction.data?.settings?.autoDirector ?? null : null,
      devices: cameras.ok && !cameras.data?.degraded ? devicesSummary(deviceRows(cameras.data?.pairings)) : null,
    });
  }, [artist, accessToken]);
  useEffect(() => { load(); }, [load]);

  if (loading || !session || !profile) return <div className="v-screen" role="status" aria-label="Loading"><Skeleton w={180} h={34} /><Skeleton h={220} /><Skeleton h={220} /></div>;

  return (
    <div className="v-screen v-settings" data-testid="settings-hub">
      <div className="v-col" style={{ gap: 6 }}>
        <h1 className="v-h1">Settings</h1>
        <span className="v-muted">{artist ? 'Your stage, your account and your devices. What you set here is used by your shows on this site and on your phone.' : 'Your account, your wallet and your privacy.'}</span>
      </div>
      {read.state === 'error' ? (
        <div className="v-error" role="alert"><span>We could not read your stage settings. The rows below still open.</span><button type="button" className="v-btn v-btn-ghost-light" onClick={load}>Try again</button></div>
      ) : null}
      {settingsSections({ artist }).map((section) => (
        <section key={section.key} className="v-col" style={{ gap: 10 }} aria-labelledby={`settings-${section.key}`} data-testid={`settings-section-${section.key}`}>
          <div className="v-col" style={{ gap: 2 }}>
            <h2 className="v-h2" id={`settings-${section.key}`}>{section.title}</h2>
            {section.hint ? <span className="v-muted" style={{ fontSize: 14 }}>{section.hint}</span> : null}
          </div>
          <div className="v-card-light">
            {section.rows.map((row) => {
              const value = rowValue(row.key, read);
              return (
                <a key={row.key} href={row.href} className="v-list-row v-settings-row" data-testid={`settings-row-${row.key}`}>
                  <span className="v-col" style={{ flex: 1, gap: 2, minWidth: 0 }}>
                    <span style={{ fontSize: 17, fontWeight: 700 }}>{row.title}</span>
                    {row.hint ? <span className="v-muted" style={{ fontSize: 14 }}>{row.hint}</span> : null}
                  </span>
                  {section.key === 'stage' && read.state === 'loading' && (row.key === 'devices' || row.key === 'direction' || row.key === 'audio') ? <Skeleton w={72} h={16} /> : value ? <span className="v-muted" style={{ fontSize: 15, textAlign: 'right' }} data-testid={`settings-value-${row.key}`}>{value}</span> : null}
                  <Chevron />
                </a>
              );
            })}
          </div>
        </section>
      ))}
      <div className="v-row" style={{ gap: 10, flexWrap: 'wrap' }}>
        <button type="button" className="v-btn v-btn-ghost-light" data-testid="settings-log-out" onClick={async () => { await getSupabase().auth.signOut(); window.location.href = '/'; }}>Log out</button>
        <span className="v-muted" style={{ fontSize: 14 }}>Signed in as {session.user.email}</span>
      </div>
    </div>
  );
}

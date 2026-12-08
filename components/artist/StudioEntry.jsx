'use client';
// components/artist/StudioEntry.jsx — which screen a show opens on the
// website: the studio board, or the console.
//
// Korey, 8 Dec 2026: "on the web app, the default setting is that the web
// app user is the controller unless otherwise assigned. So when the user
// finishes Kit check and moves into the studio, the board they see is the
// controller board."
//
// A solo show opens the board (components/artist/StudioBoard.jsx). A
// Versus show opens the console, which has the controls two artists
// share (Conversation, Perform, handing over the stage); the board does
// not have those yet. The show is read once here to know which, and the
// screen chosen reads it again for itself.
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from '../../lib/useSession';
import { api } from '../../lib/viewerApi';
import { Skeleton, ErrorState } from '../viewer/States';
import ConsoleScreen from './ConsoleScreen';
import StudioBoard from './StudioBoard';

/** 'board' | 'console', from the show. Exported for the test. */
export const screenFor = (show) => (show?.performance_mode === 'versus' ? 'console' : 'board');

export default function StudioEntry({ showId }) {
  const router = useRouter();
  const { session, loading, accessToken } = useSession();
  const [state, setState] = useState({ screen: null, error: null });
  useEffect(() => { if (!loading && !session) router.replace('/signup?trigger=perform'); }, [loading, session, router]);
  useEffect(() => {
    if (!accessToken) return;
    let gone = false;
    (async () => {
      const r = await api(`/api/artist/shows/${showId}/console`, { accessToken });
      if (gone) return;
      setState(r.ok ? { screen: screenFor(r.data?.show), error: null } : { screen: null, error: r.data?.error || 'Could not open the studio.' });
    })();
    return () => { gone = true; };
  }, [accessToken, showId]);
  if (state.error) return <div style={{ padding: 24 }}><ErrorState title="We could not open the studio" body={state.error} backHref="/profile" backLabel="Your profile" /></div>;
  if (!state.screen) return <div style={{ padding: 24 }} role="status" aria-label="Loading the studio"><Skeleton h={56} /><div style={{ height: 12 }} /><Skeleton h={480} /></div>;
  return state.screen === 'console' ? <ConsoleScreen showId={showId} /> : <StudioBoard showId={showId} />;
}

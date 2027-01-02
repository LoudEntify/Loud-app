'use client';
// A saved clip: play it, share it, download it. Its artist can also make
// it public, private or delete it.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/viewerApi';
import { useSession } from '../lib/useSession';
import { getSupabase } from '../lib/supabaseClient';
import { formatDuration } from '../lib/insights';
import { Skeleton, ErrorState } from './viewer/States';
import { Share } from './viewer/Icons';

export default function WatchClip({ clipId }) {
  const { session, loading } = useSession();
  const [clip, setClip] = useState(null);
  const [url, setUrl] = useState(null);
  const [problem, setProblem] = useState(null);
  const [note, setNote] = useState('');
  const [sure, setSure] = useState(false);

  const load = useCallback(async () => {
    setProblem(null);
    const { data } = await getSupabase().from('clips').select('id, title, start_ms, end_ms, visibility, artist_id').eq('id', clipId).maybeSingle();
    if (!data) { setProblem('We could not find that clip. The link may be wrong, or the artist keeps it private.'); return; }
    setClip(data);
    const r = await api(`/api/clips/${clipId}/url`, { accessToken: session?.access_token });
    if (r.ok) setUrl(r.data.url); else setProblem(r.data?.error || 'This clip would not load.');
  }, [clipId, session?.access_token]);
  useEffect(() => { if (!loading) load(); }, [loading, load]);

  if (problem) return <div className="v-screen"><ErrorState title={problem} onRetry={load} backHref="/discover" backLabel="Discover" /></div>;
  if (!clip || !url) return <div className="v-screen" role="status" aria-label="Loading clip"><Skeleton h={30} w={200} /><Skeleton h={420} /></div>;

  const mine = session?.user?.id === clip.artist_id;
  const open = clip.visibility === 'public';
  const link = typeof window === 'undefined' ? '' : `${window.location.origin}/clip/${clip.id}`;

  async function shareLink() {
    if (navigator.share) { navigator.share({ url: link }).catch(() => {}); return; }
    await navigator.clipboard?.writeText(link);
    setNote('Link copied.');
  }
  async function setOpen(next) {
    const { error } = await getSupabase().from('clips').update({ visibility: next }).eq('id', clip.id);
    if (error) setNote('That did not save. Try again.'); else setClip({ ...clip, visibility: next });
  }
  async function remove() {
    if (!sure) { setSure(true); return; }
    const r = await api(`/api/clips/${clip.id}`, { method: 'DELETE', accessToken: session?.access_token });
    if (r.ok) window.location.assign('/profile'); else setNote('That did not delete. Try again.');
  }

  return (
    <div className="v-screen v-col" style={{ gap: 14 }}>
      <h1 className="v-h1" style={{ fontSize: 28 }}>{clip.title}</h1>
      {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
      <video src={url} controls loop playsInline autoPlay muted style={{ width: '100%', maxWidth: 360, maxHeight: '60dvh', alignSelf: 'center', borderRadius: 16, background: '#011627' }} />
      <span className="v-muted">{formatDuration(clip.end_ms - clip.start_ms)} · {open ? 'Anyone can watch it' : 'Only you can see it'}</span>
      <a className="v-btn v-btn-lg v-btn-teal" href={url} download={`${clip.title || 'clip'}.mp4`}>Download the video</a>
      {open && <button className="v-btn v-btn-ghost-light" onClick={shareLink}><Share />Share a link</button>}
      {mine && <button className="v-btn v-btn-ghost-light" onClick={() => setOpen(open ? 'private' : 'public')}>{open ? 'Hide it from everyone else' : 'Show it on my page and Discover'}</button>}
      {mine && <button className="v-btn v-btn-ghost-light" onClick={remove}>{sure ? 'Press again to delete for good' : 'Delete this clip'}</button>}
      <span role="status" className="v-muted">{note}</span>
    </div>
  );
}

'use client';
// components/artist/ClipEditorScreen.jsx — New clip (ClipEditor.dc.html).
// Trim up to 90 seconds from a recording, watch the stretch chosen, name
// it and save. The server cuts the file (POST /api/clips); the saved clip
// opens on its own page, to share or download.
import { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/viewerApi';
import { useRouter } from 'next/navigation';
import { useSession } from '../../lib/useSession';
import { getSupabase } from '../../lib/supabaseClient';
import { formatDuration } from '../../lib/insights';
import { track } from '../../lib/telemetry';
import { Skeleton, ErrorState, Empty } from '../viewer/States';
import { Close } from '../viewer/Icons';

const MAX = 90000;
export default function ClipEditorScreen({ recordingId = null }) {
  const router = useRouter();
  const { session, profile, loading } = useSession();
  const [recordings, setRecordings] = useState(null);
  const [rec, setRec] = useState(null);
  const [start, setStart] = useState(0); const [end, setEnd] = useState(45000); const [title, setTitle] = useState(''); const [busy, setBusy] = useState(false); const [saved, setSaved] = useState(null);
  const [url, setUrl] = useState(null); const [sound, setSound] = useState(true); const [open, setOpen] = useState(false);
  const video = useRef(null);
  useEffect(() => {
    setUrl(null);
    if (!rec?.id || !session) return;
    api(`/api/recordings/${rec.id}/url?purpose=play`, { accessToken: session.access_token }).then((r) => { if (r.ok) setUrl(r.data.url); });
  }, [rec?.id, session]);
  // Moving the start shows the new first frame.
  useEffect(() => { if (video.current) video.current.currentTime = start / 1000; }, [start, url]);
  const loop = () => { const v = video.current; if (v && v.currentTime * 1000 >= end) v.currentTime = start / 1000; };
  useEffect(() => { if (!session) return; getSupabase().from('recordings').select('id, title, duration_ms, recorded_at, show_id').eq('artist_id', session.user.id).order('recorded_at', { ascending: false }).limit(20).then(({ data }) => { setRecordings(data || []); const pick = (data || []).find((r) => r.id === recordingId) || data?.[0] || null; setRec(pick); if (pick?.duration_ms) setEnd(Math.min(45000, pick.duration_ms)); }); }, [session, recordingId]);
  async function save() {
    setBusy(true);
    const r = await fetch('/api/clips', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ recordingId: rec.id, startMs: start, endMs: end, title: title.trim(), sound, visibility: open ? 'public' : 'private' }) }).catch(() => null);
    const data = await r?.json().catch(() => null);
    setBusy(false);
    if (!r?.ok) { setSaved({ error: data?.error || 'We could not save that clip. Check your connection and try again.' }); return; }
    track('clip.shared', { length_ms: end - start });
    router.push(`/clip/${data.clip.id}`);
  }
  if (loading || recordings === null) return <div className="v-screen" role="status" aria-label="Loading"><Skeleton w={120} h={30} /><Skeleton h={300} /></div>;
  if (profile?.role !== 'artist') return <div className="v-screen"><ErrorState title="Clips are for artists" retry={false} backHref="/profile" backLabel="Your profile" /></div>;
  if (!recordings.length) return <div className="v-screen"><Empty title="No recordings yet" body="Clips are cut from a past show. Perform one first." action="Schedule a show" actionHref="/artist/schedule" /></div>;
  const len = end - start;
  const dur = rec?.duration_ms || MAX * 4;
  return (
    <div className="v-screen" data-testid="clip-editor">
      <div className="v-row" style={{ justifyContent: 'space-between' }}><a href="/profile" aria-label="Close" className="v-icon-btn v-btn-ghost-light"><Close /></a><h1 className="v-h1" style={{ fontSize: 28 }}>New clip</h1><span style={{ width: 44 }} /></div>
      <label className="v-field">From<select value={rec?.id || ''} onChange={(e) => { const r = recordings.find((x) => x.id === e.target.value); setRec(r); setStart(0); setEnd(Math.min(45000, r?.duration_ms || 45000)); }}>{recordings.map((r) => <option key={r.id} value={r.id}>{r.title} · {new Date(r.recorded_at).toLocaleDateString('en-GB')}</option>)}</select></label>
      <div style={{ width: '100%', maxWidth: 270, aspectRatio: '9/16', margin: '0 auto', background: '#011627', borderRadius: 16, overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'rgba(253,255,252,0.7)' }} aria-label="Clip preview">
        {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
        {url ? <video ref={video} src={url} controls playsInline muted={!sound} onTimeUpdate={loop} style={{ width: '100%', height: '100%', objectFit: 'contain' }} /> : <span className="v-kicker">Loading video</span>}
      </div>
      <div className="v-row" style={{ justifyContent: 'space-between' }}><span style={{ fontWeight: 700 }}>{formatDuration(len)} selected</span><span className="v-muted">90 seconds max</span></div>
      <div aria-label="Trim" className="v-col" style={{ gap: 6 }}>
        <label className="v-field">Trim start ({formatDuration(start)})<input type="range" min={0} max={Math.max(0, dur - 1000)} step={500} value={start} onChange={(e) => { const s = Number(e.target.value); setStart(s); setEnd((en) => Math.min(Math.max(en, s + 1000), s + MAX, dur)); }} aria-label="Trim start" /></label>
        <label className="v-field">Trim end ({formatDuration(end)})<input type="range" min={1000} max={dur} step={500} value={end} onChange={(e) => { const en = Number(e.target.value); setEnd(Math.min(en, start + MAX)); if (en <= start) setStart(Math.max(0, en - 1000)); }} aria-label="Trim end" /></label>
      </div>
      <label className="v-field">Title<input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="Say what this moment is" /></label>
      <div className="v-row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="v-btn v-btn-ghost-light" aria-pressed={sound} onClick={() => setSound(!sound)}>{sound ? 'Sound on' : 'Sound off'}</button>
        <button type="button" className="v-btn v-btn-ghost-light" aria-pressed={open} onClick={() => setOpen(!open)}>{open ? 'Anyone can watch' : 'Only me'}</button>
      </div>
      {saved?.error && <ErrorState title="Could not save the clip" body={saved.error} retry={false} backHref={null} />}
      <button className="v-btn v-btn-lg v-btn-teal" disabled={busy || !title.trim() || len <= 0 || len > MAX} onClick={save} data-testid="save-clip">{busy ? 'Cutting your clip' : 'Save clip'}</button>
    </div>
  );
}

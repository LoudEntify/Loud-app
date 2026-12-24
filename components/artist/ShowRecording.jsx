'use client';
// components/artist/ShowRecording.jsx — the recording of the show that
// just ended: being saved, ready to play, or not there, said plainly.
//
// Korey, 23 Dec 2026: "i have upgraded live kit. Can you now implement
// the playback and recording?"
//
// With the real recorder the file reaches storage a while after End
// show. This card asks the server every few seconds
// (/api/artist/shows/:id/recording, lib/pipeline/showRecording.js) until
// the answer is ready, failed or not recorded, and says which. It used
// to read the table once and say "still being finalised" for ever.
// When it is ready the artist can play it here, and choose who can see
// it, before doing anything else.
import { useEffect, useRef, useState } from 'react';
import { getSupabase } from '../../lib/supabaseClient';
import { api } from '../../lib/viewerApi';
import { formatDuration } from '../../lib/insights';
import { RECORDING_POLL_MS, RECORDING_POLL_FOR_MS, recordingLine } from '../../lib/pipeline/recordingWords';
import { Play } from '../viewer/Icons';

export default function ShowRecording({ showId, title, accessToken, onReady }) {
  const [st, setSt] = useState({ state: 'finalising', line: 'Checking the recording.', recording: null });
  const [visibility, setVis] = useState(null);
  const [play, setPlay] = useState({ url: null, busy: false, error: null });
  const told = useRef(false);

  useEffect(() => {
    if (!accessToken || !showId) return undefined;
    let stop = false; let timer = null; let misses = 0;
    const began = Date.now();
    async function ask() {
      const r = await api(`/api/artist/shows/${showId}/recording`, { accessToken });
      if (stop) return;
      const waited = Date.now() - began;
      if (r.ok && r.data?.state) {
        setSt(r.data);
        if (r.data.state === 'ready' && r.data.recording) {
          setVis((v) => v || r.data.recording.visibility || 'private');
          if (!told.current) { told.current = true; onReady?.(r.data.recording); }
          if (!r.data.pending) return;
        } else if (r.data.state !== 'finalising' && !r.data.pending) return;
        // `pending`: the answer is final, and a camera's own file is still uploading. Asking again is what writes its row.
      } else { misses += 1; }
      // Still being saved, or the question did not get through: ask again, for a while.
      if (waited < RECORDING_POLL_FOR_MS && misses < 6) timer = setTimeout(ask, RECORDING_POLL_MS);
      else setSt((s) => (s.state === 'finalising' ? { ...s, line: recordingLine('finalising', { waitedMs: RECORDING_POLL_FOR_MS }), gaveUp: true } : s));
    }
    ask();
    return () => { stop = true; if (timer) clearTimeout(timer); };
    // onReady is the parent's and changes every render; it is called once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken, showId]);

  const rec = st.state === 'ready' ? st.recording : null;
  async function choose(v) {
    if (!rec) return;
    setVis(v);
    await getSupabase().from('recordings').update({ visibility: v }).eq('id', rec.id);
  }
  async function watch() {
    if (!rec || play.busy) return;
    setPlay({ url: null, busy: true, error: null });
    const r = await api(`/api/recordings/${rec.id}/url`, { accessToken });
    setPlay(r.ok && r.data?.url ? { url: r.data.url, busy: false, error: null } : { url: null, busy: false, error: 'We could not open the recording. Try again in a moment.' });
  }

  return (
    <div className="v-card-light v-col" style={{ padding: 14, gap: 10 }} data-testid="recording-card" data-state={st.state}>
      {rec ? (
        <>
          <span className="v-row" style={{ gap: 8 }}><Play /><span className="v-col" style={{ gap: 0 }}><span style={{ fontWeight: 700 }} data-testid="recording-line">Recording ready</span><span className="v-muted" style={{ fontSize: 14 }}>{title} · {formatDuration(rec.duration_ms || 0)}{rec.training_copy ? ' · training copy kept' : ''}</span></span></span>
          {play.url ? (
            // The show as viewers saw it: the cuts, looks and transitions are in the picture.
            <video controls autoPlay playsInline src={play.url} data-testid="recording-player" style={{ width: '100%', maxHeight: '70vh', borderRadius: 12, background: '#011627' }} />
          ) : (
            <button type="button" className="v-btn v-btn-lg v-btn-teal" onClick={watch} disabled={play.busy} data-testid="recording-watch"><Play />{play.busy ? 'Opening' : 'Watch it back'}</button>
          )}
          {play.error ? <span role="alert" style={{ fontSize: 14 }}>{play.error}</span> : null}
          <span className="v-muted" style={{ fontSize: 13, fontWeight: 700, letterSpacing: '.08em' }} id="recording-who">WHO CAN SEE IT</span>
          <div className="v-row" style={{ gap: 6 }} role="group" aria-labelledby="recording-who">{['public', 'unlisted', 'private'].map((v) => <button key={v} className="v-chip v-chip-light" aria-pressed={visibility === v} onClick={() => choose(v)} data-testid={`vis-${v}`}>{v[0].toUpperCase() + v.slice(1)}</button>)}</div>
        </>
      ) : (
        <span className={st.state === 'finalising' ? 'v-muted' : undefined} role="status" data-testid="recording-line">{st.line || recordingLine(st.state, { reason: st.reason })}</span>
      )}
    </div>
  );
}

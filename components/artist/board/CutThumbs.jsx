'use client';
// components/artist/board/CutThumbs.jsx — good cut or bad cut, for the
// cut that is on air now.
//
// Korey, 20 Dec 2026: "A thumbs up or down for the artist on each cut."
// On the board it is for whoever is at the controller while the show
// runs: one press as a cut lands, on the director's cuts and on their
// own. The whole show can be gone through afterwards on the post-show
// page (CutReview). lib/director/feedback.js says why this matters.
//
// The cut is named by its number in the show, which every screen has in
// the programme, so nothing has to be fetched before a press.
import { useEffect, useState } from 'react';
import { api } from '../../../lib/viewerApi';
import { FEEDBACK_REASONS } from '../../../lib/director/feedback.js';

export default function CutThumbs({ showId, accessToken, cutSeq, onError = () => {} }) {
  const [mark, setMark] = useState({ seq: 0, verdict: null, reason: null });
  const [busy, setBusy] = useState(false);
  // A new cut is a new question.
  useEffect(() => { setMark({ seq: cutSeq, verdict: null, reason: null }); }, [cutSeq]);
  if (!cutSeq) return null;

  async function send(verdict, reason = null) {
    if (busy) return;
    setBusy(true);
    const seq = cutSeq;
    const r = await api(`/api/artist/shows/${showId}/decisions`, { method: 'POST', accessToken, body: { cut_seq: seq, verdict, reason: reason || undefined } }).catch(() => ({ ok: false }));
    setBusy(false);
    if (r.ok) setMark((m) => (m.seq === seq ? { seq, verdict, reason } : m));
    else onError(r.data?.error || 'That did not save. Try again.');
  }
  const mine = mark.seq === cutSeq ? mark : { verdict: null, reason: null };

  return (
    <div className="v-board-thumbs" data-testid="board-thumbs" data-cut={cutSeq}>
      <span className="v-board-label" id="board-thumbs-label">THIS CUT</span>
      <div className="v-board-chips" role="group" aria-labelledby="board-thumbs-label">
        <button type="button" className="v-board-chip" aria-pressed={mine.verdict === 'good'} disabled={busy} onClick={() => send('good')} data-testid="board-thumb-good">Good cut</button>
        <button type="button" className="v-board-chip" aria-pressed={mine.verdict === 'bad'} disabled={busy} onClick={() => send('bad', mine.reason)} data-testid="board-thumb-bad">Bad cut</button>
      </div>
      {mine.verdict === 'bad' ? (
        <div className="v-board-chips" role="group" aria-label="What was wrong with it" data-testid="board-thumb-reasons">
          {FEEDBACK_REASONS.filter((r) => r.code !== 'other').map((r) => (
            <button key={r.code} type="button" className="v-board-chip" aria-pressed={mine.reason === r.code} disabled={busy} onClick={() => send('bad', r.code)} data-testid={`board-thumb-reason-${r.code}`}>{r.label}</button>
          ))}
        </div>
      ) : null}
      <span className="v-muted" style={{ fontSize: 13 }} role="status" data-testid="board-thumb-line">
        {mine.verdict === 'good' ? 'Marked good.' : mine.verdict === 'bad' ? (mine.reason ? 'Marked bad, with the reason.' : 'Marked bad. Say why if you can.') : 'Your marks teach the director what you like.'}
      </span>
    </div>
  );
}

'use client';
// components/artist/CutReview.jsx — every cut of a show, for the artist
// to mark good or bad after it has ended.
//
// Korey, 20 Dec 2026: "A thumbs up or down for the artist on each cut."
// The board has the same two buttons for the cut on air; this is the
// whole show, oldest first, with what was marked live already shown.
// lib/director/feedback.js has the list of reasons and why it matters.
import { useEffect, useState } from 'react';
import { api } from '../../lib/viewerApi';
import { FEEDBACK_REASONS, reviewLine } from '../../lib/director/feedback.js';

export default function CutReview({ showId, accessToken }) {
  const [state, setState] = useState({ loading: true, cuts: [], error: null });
  const [busy, setBusy] = useState(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!accessToken || !open) return;
    let stop = false;
    api(`/api/artist/shows/${showId}/decisions`, { accessToken }).then((r) => {
      if (stop) return;
      setState(r.ok ? { loading: false, cuts: r.data.cuts || [], error: null } : { loading: false, cuts: [], error: r.data?.error || 'We could not read the cuts of this show.' });
    });
    return () => { stop = true; };
  }, [accessToken, showId, open]);

  async function mark(cut, verdict, reason = null) {
    if (busy) return;
    setBusy(cut.decision_id);
    const r = await api(`/api/artist/shows/${showId}/decisions`, { method: 'POST', accessToken, body: { decision_id: cut.decision_id, verdict, reason: reason || undefined } }).catch(() => ({ ok: false }));
    setBusy(null);
    if (r.ok) setState((s) => ({ ...s, error: null, cuts: s.cuts.map((c) => (c.decision_id === cut.decision_id ? { ...c, verdict, reason: verdict === 'bad' ? reason : null } : c)) }));
    else setState((s) => ({ ...s, error: r.data?.error || 'That did not save. Try again.' }));
  }

  return (
    <div className="v-card-light v-col" style={{ padding: 14, gap: 10 }} data-testid="cut-review">
      <span style={{ fontWeight: 700 }}>Mark the cuts</span>
      <span className="v-muted" style={{ fontSize: 14 }}>Say which cuts were good and which were not. This is what teaches the director your taste.</span>
      {!open ? (
        <button type="button" className="v-btn v-btn-ghost-light" style={{ alignSelf: 'flex-start' }} onClick={() => setOpen(true)} data-testid="cut-review-open">Go through the cuts</button>
      ) : state.loading ? (
        <span className="v-muted" role="status">Reading the cuts</span>
      ) : (
        <>
          <span style={{ fontSize: 14 }} role="status" data-testid="cut-review-line">{reviewLine(state.cuts)}</span>
          {state.error ? <span role="alert" style={{ fontSize: 14, color: 'var(--red, #b3261e)' }}>{state.error}</span> : null}
          <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 460, overflowY: 'auto' }} data-testid="cut-review-list">
            {state.cuts.map((c, i) => (
              <li key={c.decision_id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: '8px 0', borderTop: i ? '1px solid rgba(1,22,39,.1)' : 'none' }} data-testid={`cut-review-row-${i}`}>
                <span style={{ width: 52, fontVariantNumeric: 'tabular-nums', fontWeight: 700 }}>{c.at || '--:--'}</span>
                <span style={{ flex: '1 1 160px', minWidth: 0 }}>
                  <span style={{ display: 'block' }}>{c.line}</span>
                  <span className="v-muted" style={{ fontSize: 13 }}>{c.perf ? `Performance ${c.perf} · ` : ''}{c.who}{c.held_ms ? ` · after ${Math.round(c.held_ms / 100) / 10} s` : ''}</span>
                </span>
                <span role="group" aria-label={`The cut at ${c.at}`} style={{ display: 'inline-flex', gap: 6 }}>
                  <button type="button" className="v-chip v-chip-light" style={{ minHeight: 44, minWidth: 64 }} aria-pressed={c.verdict === 'good'} disabled={busy === c.decision_id} onClick={() => mark(c, 'good')} data-testid={`cut-review-good-${i}`}>Good</button>
                  <button type="button" className="v-chip v-chip-light" style={{ minHeight: 44, minWidth: 64 }} aria-pressed={c.verdict === 'bad'} disabled={busy === c.decision_id} onClick={() => mark(c, 'bad', c.reason)} data-testid={`cut-review-bad-${i}`}>Bad</button>
                </span>
                {c.verdict === 'bad' ? (
                  <label style={{ flex: '1 1 100%', display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
                    What was wrong
                    <select value={c.reason || ''} disabled={busy === c.decision_id} onChange={(e) => mark(c, 'bad', e.target.value || null)} style={{ minHeight: 44, borderRadius: 10, padding: '0 10px', border: '1px solid rgba(1,22,39,.3)', background: '#fff', color: 'var(--ink)', fontSize: 15 }} data-testid={`cut-review-reason-${i}`}>
                      <option value="">Not said</option>
                      {FEEDBACK_REASONS.map((r) => <option key={r.code} value={r.code}>{r.label}</option>)}
                    </select>
                  </label>
                ) : null}
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}

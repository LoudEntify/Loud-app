'use client';
// components/artist/board/PerformBar.jsx — Perform, and End performance.
//
// Korey, 20 Dec 2026: "let us have an active perform button. So we can
// differentiate when an artist performs from when they are talking ...
// when the performance ends the artist can tap end performance to end
// that performance session. This is different from end show. So if an
// artist is performing 5 songs, they need to tap in and out of
// performance 5 times each." And: "when artist tap perform they can
// choose if they want to use a saved cue, auto director, or manual
// director."
//
// One button, then one question. Perform opens the three answers to
// "who cuts this performance"; tapping an answer starts it. While it is
// on, the bar says which performance it is, how long it has run and who
// is cutting, and the button is End performance. The rules are the
// programme's (lib/program.js); the words are lib/director/performances.js.
import { useEffect, useState } from 'react';
import { PERFORM_CHOICES, performClock, performLine } from '../../../lib/director/performances.js';

export default function PerformBar({ program, cameras = 2, cueBlocked = null, onStart, onEnd, busy = false }) {
  const perf = program?.perf || { on: false, n: 0 };
  const [asking, setAsking] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (perf.on) setAsking(false); }, [perf.on]);
  useEffect(() => {
    if (!perf.on) return undefined;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [perf.on, perf.n]);

  return (
    <div className="v-board-perform" data-testid="board-perform" data-on={perf.on ? 'yes' : 'no'} data-n={perf.n || 0} data-direction={perf.on ? perf.direction : ''}>
      {perf.on ? (
        <>
          <div className="v-row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <strong className="v-board-perform-on" data-testid="board-perform-status"><span aria-hidden="true" className="v-board-perform-dot" />PERFORMANCE {perf.n} · {performClock(perf, now)}</strong>
            <button type="button" className="v-board-perform-end" onClick={() => onEnd()} disabled={busy} data-testid="board-perform-end">End performance</button>
          </div>
        </>
      ) : asking ? (
        <div className="v-col" style={{ gap: 8 }}>
          <span className="v-board-label" id="board-perform-ask">WHO CUTS THIS PERFORMANCE</span>
          <div className="v-row" style={{ gap: 8, flexWrap: 'wrap' }} role="group" aria-labelledby="board-perform-ask">
            {PERFORM_CHOICES.map((c) => {
              const blocked = c.key === 'cue' ? cueBlocked : null;
              return (
                <button key={c.key} type="button" className="v-board-choice" disabled={busy || Boolean(blocked)} onClick={() => onStart(c.key)} data-testid={`board-perform-${c.key}`}>
                  <strong>{c.label}</strong><span>{blocked || c.line}</span>
                </button>
              );
            })}
          </div>
          <button type="button" className="v-board-chip" style={{ alignSelf: 'flex-start' }} onClick={() => setAsking(false)} data-testid="board-perform-cancel">Not yet</button>
        </div>
      ) : (
        <button type="button" className="v-board-perform-go" onClick={() => setAsking(true)} disabled={busy} data-testid="board-perform-go">Perform</button>
      )}
      <span className="v-muted" style={{ fontSize: 14 }} role="status" data-testid="board-perform-line">{performLine(program, { cameras })}</span>
    </div>
  );
}

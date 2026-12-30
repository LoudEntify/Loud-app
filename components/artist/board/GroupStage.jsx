'use client';
// components/artist/board/GroupStage.jsx — a group show's stage, on the
// host's board and on a guest's screen (docs/GROUP_SHOW.md).
//
// Korey, 7 Dec: "a button for performing with a sub-option to choose the
// performer, and another for talking". 30 Dec: only the performer is
// heard, and the host can overrule that.
//
// The host: Talk, a row for each artist with "Put on stage", and during
// a performance the sound switch. A guest: the same list to read, and
// "End my turn" while they are the one on stage. Every button is at
// least 44px high (the .v-board-choice and .v-btn rules).
import { useEffect, useRef } from 'react';
import { soundOnAir, seatOnStage } from '../../../lib/pipeline/groupShow';
import { slotOfIdentity } from '../../../lib/player/liveRoomRules';
import { seatLine, soundLine, guestLine } from '../../../lib/board/groupStageWords';

export function GroupStage({ stage, inRoom = [], live = false, busy = false, onPerform, onTalk, onSound, say = () => {} }) {
  if (!stage) return <span className="v-muted" role="status">Loading who is in the show.</span>;
  const host = stage.host;
  const on = seatOnStage(stage.view);
  const mine = on && on === stage.mySeat;
  const run = async (fn) => { const r = await fn(); if (r && !r.ok && r.error) say(r.error); };
  return (
    <div className="v-col" style={{ gap: 12 }} data-testid="group-stage" data-view={stage.view} data-sound={stage.sound}>
      {host ? (
        <div className="v-row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="v-board-choice" aria-pressed={!on} disabled={busy} onClick={() => run(onTalk)} data-testid="group-talk"><strong>Talk</strong><span>Everybody on screen, everybody heard</span></button>
        </div>
      ) : <span style={{ fontSize: 15 }} data-testid="group-guest-line">{guestLine(stage)}</span>}

      <ul className="v-col" style={{ gap: 6, listStyle: 'none', margin: 0, padding: 0 }} data-testid="group-seats">
        {stage.seats.map((seat) => {
          const line = seatLine(seat, { inRoom, live });
          return (
            <li key={seat.slot} className="v-row" style={{ gap: 10, alignItems: 'center', minHeight: 48, padding: '6px 10px', borderRadius: 10, background: line.state === 'on_stage' ? '#2ec4b61f' : '#ffffff0a', border: `2px solid ${line.state === 'on_stage' ? 'var(--v-teal)' : 'transparent'}` }} data-testid={`group-seat-${seat.slot}`} data-state={line.state}>
              <span className="v-col" style={{ gap: 2, flex: 1, minWidth: 0 }}>
                <strong style={{ fontSize: 16, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{line.name}</strong>
                {line.tags.length ? <span className="v-muted" style={{ fontSize: 13 }}>{line.tags.join(' · ')}</span> : null}
              </span>
              {host && line.canPerform ? <button type="button" className="v-btn v-btn-ghost-light" style={{ minHeight: 44 }} disabled={busy} onClick={() => run(() => onPerform(seat.slot))} data-testid={`group-perform-${seat.slot}`}>Put on stage</button> : null}
              {!host && seat.me && seat.onStage ? <button type="button" className="v-btn v-btn-ghost-light" style={{ minHeight: 44 }} disabled={busy} onClick={() => run(onTalk)} data-testid="group-end-turn">End my turn</button> : null}
            </li>
          );
        })}
      </ul>

      {on ? (
        <div className="v-col" style={{ gap: 6 }} data-testid="group-sound">
          <span className="v-board-label">SOUND</span>
          <span style={{ fontSize: 14 }}>{soundLine(stage)}</span>
          {host ? (
            <div className="v-row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="v-board-choice" aria-pressed={stage.sound !== 'everyone'} disabled={busy} onClick={() => run(() => onSound('performer'))} data-testid="group-sound-performer"><strong>Performer only</strong><span>How every performance starts</span></button>
              <button type="button" className="v-board-choice" aria-pressed={stage.sound === 'everyone'} disabled={busy} onClick={() => run(() => onSound('everyone'))} data-testid="group-sound-everyone"><strong>Let everybody be heard</strong><span>For this performance only</span></button>
            </div>
          ) : null}
        </div>
      ) : null}
      {mine && host ? <span className="v-muted" style={{ fontSize: 13 }}>You are on the main stage. Press Talk to bring everybody back.</span> : null}
      {host ? <span className="v-muted" style={{ fontSize: 13 }}>Each artist is their own camera. Ask everybody to wear earphones: a speaker next to an open microphone echoes into the show.</span> : null}
    </div>
  );
}

/**
 * The other artists, heard. One hidden <audio> per performer, silenced
 * by the same rule as the finished programme (soundOnAir): everybody
 * while they talk, only the performer while one performs, unless the
 * host has opened it. An artist never hears their own seat.
 */
export function GroupVoices({ voices = [], mySeat, view, sound }) {
  const box = useRef(null);
  const playing = useRef(new Map());   // track sid -> { el, track, slot }
  useEffect(() => {
    const want = new Map(voices.map((v) => [v.track.sid, v]));
    for (const [sid, p] of playing.current) {
      if (want.has(sid)) continue;
      try { p.track.detach(p.el); } catch { /* gone */ }
      p.el.remove(); playing.current.delete(sid);
    }
    for (const [sid, v] of want) {
      if (playing.current.has(sid) || !box.current) continue;
      const el = document.createElement('audio'); el.autoplay = true;
      try { v.track.attach(el); } catch { continue; }
      box.current.appendChild(el);
      el.play?.().catch(() => {});
      playing.current.set(sid, { el, track: v.track, slot: slotOfIdentity(v.identity) });
    }
    for (const p of playing.current.values()) p.el.muted = p.slot === mySeat || !soundOnAir({ mode: 'group', view, slot: p.slot, sound });
  }, [voices, mySeat, view, sound]);
  useEffect(() => () => { for (const p of playing.current.values()) { try { p.track.detach(p.el); } catch { /* gone */ } p.el.remove(); } playing.current.clear(); }, []);
  return <div ref={box} hidden data-testid="group-voices" data-count={voices.length} />;
}

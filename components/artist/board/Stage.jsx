'use client';
// components/artist/board/Stage.jsx — the two kinds of picture on the
// studio board: a stage (what viewers see, or a camera with a look being
// tried) and a camera tile.
//
// The stage is lib/player/programStage.js, the one a viewer's page and
// the page that composes the show draw with, so a look or a transition
// judged here is the one that goes out.
import { useEffect, useRef } from 'react';
import { createProgramStage } from '../../../lib/player/programStage';
import { roleOfIdentity } from '../../../lib/player/liveRoomRules';
import { CUTS } from '../../../lib/liveCuts';

export const WHOLE = { x: 0, y: 0, w: 1, h: 1 };
export const cameraLabel = (role) => (role === 'spare' ? 'Spare' : CUTS.find((c) => c.role === role)?.label || role || 'Camera');

/** A stage in a box, kept in step with what it should show. */
export function StageBox({ cameras, layers, transition, testid, tone = 'plain', landscape = false }) {
  const host = useRef(null);
  const stage = useRef(null);
  useEffect(() => {
    stage.current = createProgramStage({ fit: 'cover' }).mount(host.current);
    return () => { stage.current?.destroy(); stage.current = null; };
  }, []);
  useEffect(() => {
    stage.current?.setFeeds(cameras);
    stage.current?.setProgram({ layers, transition });
  });
  return <div ref={host} className="v-board-stage" data-tone={tone} data-testid={testid} data-showing={layers[0]?.identity || ''} data-look={layers[0]?.look?.lut || 'none'} style={{ aspectRatio: landscape ? '16 / 9' : '9 / 16' }} />;
}

/** One camera in the list: its own <video>, attached once. Click to line it up, double-click to take it. */
export function FeedTile({ camera, role: given = null, air, picked, number, onPick, onTake, landscape = false }) {
  const video = useRef(null);
  useEffect(() => {
    const el = video.current; const track = camera.track;
    if (!el || !track) return undefined;
    try { track.attach(el); el.play?.().catch(() => {}); } catch { /* a track that has gone */ }
    return () => { try { track.detach(el); } catch { /* gone */ } };
  }, [camera.track]);
  const role = given || roleOfIdentity(camera.identity);
  // The artist's own device, when a phone has been given Main: say whose
  // picture this is, since its name is no longer Main.
  const own = camera.identity.startsWith('contestant-') && role !== 'main';
  return (
    <button type="button" className="v-board-tile" onClick={onPick} onDoubleClick={onTake} aria-pressed={picked} data-air={air ? 'yes' : 'no'} data-picked={picked ? 'yes' : 'no'} data-testid={`board-feed-${role}`}
      aria-label={`${cameraLabel(role)} camera${air ? ', on air' : ''}${picked ? ', in the preview' : ''}. Double-click to take.`}>
      <span className="v-board-tile-picture" style={{ aspectRatio: landscape ? '16 / 9' : '9 / 16' }}>
        <video ref={video} muted playsInline autoPlay />
        {air ? <span className="v-board-flag" data-kind="air">ON AIR</span> : null}
        {number ? <span className="v-board-flag" data-kind="key">{number}</span> : null}
      </span>
      <span className="v-board-tile-name">{cameraLabel(role)}{own ? ' · this device' : ''}</span>
    </button>
  );
}

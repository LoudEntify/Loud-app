'use client';
// components/artist/board/CameraRemote.jsx — one paired camera's
// controls, on the controller.
//
// Korey, 8 Dec 2026: "the control of the mobile device from the desktop."
//
// Zoom, lens (back or front), mirror and turn of a phone that is paired
// as a camera, set from here, and its moves (a push in, a pull out, a
// pan, a bop). The request is stored by the server and the phone is told
// to check in for it at once (lib/cameraRemote.js, lib/cameraNudge.js). What is shown is what the phone last said it is
// doing; between asking and the phone doing it, the line says Sent.
//
// A phone on an app from before this reports nothing about its camera,
// so it is not offered controls it would ignore.
import { useState } from 'react';
import { api } from '../../../lib/viewerApi';
import { controlView } from '../../../lib/cameraRemote.js';
import { nextZoom } from '../../../lib/kitSteps.js';

export default function CameraRemote({ pairing, accessToken, onChanged = () => {}, onError = () => {} }) {
  const [asked, setAsked] = useState(null);     // the newest `remote` this screen got back
  const [busy, setBusy] = useState(false);
  const view = controlView({ ...pairing, remote: asked && (!pairing.remote || asked.seq > pairing.remote.seq) ? asked : pairing.remote });
  if (!view.supported) return <span className="v-muted" style={{ fontSize: 13 }} data-testid={`remote-unsupported-${pairing.id}`}>To control this camera from here, update the Loudentify app on that phone and pair it again.</span>;

  async function send(change) {
    if (busy) return;
    setBusy(true);
    const r = await api('/api/camfeed/pair', { method: 'POST', accessToken, body: { action: 'control', id: pairing.id, change } }).catch(() => ({ ok: false }));
    setBusy(false);
    if (r.ok && r.data?.remote) {
      setAsked(r.data.remote); onChanged();
      // The phone is told to check in at once, and reports back a moment
      // after it has done what was asked: look again then, not in five seconds.
      for (const ms of [1200, 3000]) setTimeout(onChanged, ms);
    } else onError(r.data?.error || 'That did not reach the camera. Try again.');
  }
  // Moves: done once, over a few seconds, by the phone's own lens.
  const pushTo = Math.round(Math.min(view.limits.max, view.zoom * 1.25) * 10) / 10;
  const canPush = view.canZoom && pushTo > view.zoom;
  const zoomTo = (direction) => send({ zoom: nextZoom(view.zoom, direction, view.limits) });

  return (
    <div className="v-board-remote" data-testid={`remote-${pairing.id}`} data-settled={view.settled ? 'yes' : 'no'}>
      <div className="v-board-remote-zoom" role="group" aria-label="Zoom">
        <button type="button" className="v-icon-btn v-btn-ghost-light" onClick={() => zoomTo(-1)} disabled={busy || !view.canZoom || view.zoom <= view.limits.min} aria-label="Zoom out" data-testid={`remote-zoom-out-${pairing.id}`}>−</button>
        <output aria-live="polite" data-testid={`remote-zoom-${pairing.id}`}>{view.zoom.toFixed(1)}x</output>
        <button type="button" className="v-icon-btn v-btn-ghost-light" onClick={() => zoomTo(1)} disabled={busy || !view.canZoom || view.zoom >= view.limits.max} aria-label="Zoom in" data-testid={`remote-zoom-in-${pairing.id}`}>+</button>
      </div>
      <button type="button" className="v-board-chip" onClick={() => send({ facing: view.facing === 'back' ? 'front' : 'back' })} disabled={busy} data-testid={`remote-lens-${pairing.id}`}>{view.facing === 'back' ? 'Back camera' : 'Front camera'}</button>
      <button type="button" className="v-board-chip" aria-pressed={view.flip} onClick={() => send({ flip: !view.flip })} disabled={busy} data-testid={`remote-flip-${pairing.id}`}>Mirror</button>
      <button type="button" className="v-board-chip" aria-pressed={view.turned} onClick={() => send({ turned: !view.turned })} disabled={busy} data-testid={`remote-turn-${pairing.id}`}>Upside down</button>
      <div className="v-board-remote-moves" role="group" aria-label="Moves">
        <span className="v-board-label">MOVES</span>
        <button type="button" className="v-board-chip" onClick={() => send({ move: { type: 'zoom', to: pushTo, durationMs: 4000 } })} disabled={busy || !canPush} data-testid={`remote-push-${pairing.id}`}>Push in</button>
        <button type="button" className="v-board-chip" onClick={() => send({ move: { type: 'zoom', to: view.limits.min, durationMs: 4000 } })} disabled={busy || !view.canZoom || view.zoom <= view.limits.min} data-testid={`remote-pull-${pairing.id}`}>Pull out</button>
        <button type="button" className="v-board-chip" onClick={() => send({ move: { type: 'pan', direction: 'left', durationMs: 3000 } })} disabled={busy} data-testid={`remote-pan-left-${pairing.id}`}>Pan left</button>
        <button type="button" className="v-board-chip" onClick={() => send({ move: { type: 'pan', direction: 'right', durationMs: 3000 } })} disabled={busy} data-testid={`remote-pan-right-${pairing.id}`}>Pan right</button>
        <button type="button" className="v-board-chip" onClick={() => send({ move: { type: 'bop', direction: 'left-right', bpm: 120, durationMs: 4000 } })} disabled={busy} data-testid={`remote-bop-${pairing.id}`}>Bop</button>
      </div>
      <span className="v-muted" style={{ fontSize: 13, flex: '1 1 160px' }} role="status" data-testid={`remote-line-${pairing.id}`}>
        {!view.settled ? 'Sent to the phone.' : !view.canZoom ? 'This lens has no zoom to offer.' : `Zoom ${view.limits.min.toFixed(1)}x to ${view.limits.max.toFixed(1)}x on this lens.`}
      </span>
    </div>
  );
}

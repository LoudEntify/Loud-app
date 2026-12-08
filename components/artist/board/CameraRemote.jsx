'use client';
// components/artist/board/CameraRemote.jsx — one paired camera's
// controls, on the controller.
//
// Korey, 8 Dec 2026: "the control of the mobile device from the desktop."
//
// Zoom, lens (back or front), mirror and turn of a phone that is paired
// as a camera, set from here. The request is stored by the server and
// the phone takes it at its next check-in, a few seconds later
// (lib/cameraRemote.js). What is shown is what the phone last said it is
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
    if (r.ok && r.data?.remote) { setAsked(r.data.remote); onChanged(); } else onError(r.data?.error || 'That did not reach the camera. Try again.');
  }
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
      <span className="v-muted" style={{ fontSize: 13, flex: '1 1 160px' }} role="status" data-testid={`remote-line-${pairing.id}`}>
        {!view.settled ? 'Sent. The phone follows within a few seconds.' : !view.canZoom ? 'This lens has no zoom to offer.' : `Zoom ${view.limits.min.toFixed(1)}x to ${view.limits.max.toFixed(1)}x on this lens.`}
      </span>
    </div>
  );
}

'use client';
// components/artist/board/CameraRemote.jsx — one paired camera's
// controls, on the controller.
//
// Korey, 8 Dec 2026: "the control of the mobile device from the desktop."
//
// Zoom, lens (back or front), mirror and turn of a phone that is paired
// as a camera, set from here. Its shot sizes and its moves (zoom, pan,
// bop, dolly, each with its options) are the Techniques panel beside
// this file, which asks the same way. The request is stored by the server and the phone is told
// to check in for it at once (lib/cameraRemote.js, lib/cameraNudge.js). What is shown is what the phone last said it is
// doing; between asking and the phone doing it, the line says Sent.
//
// A phone on an app from before this reports nothing about its camera,
// so it is not offered controls it would ignore.
import { useState } from 'react';
import { api } from '../../../lib/viewerApi';
import { controlView, FRAME_RATES } from '../../../lib/cameraRemote.js';
import { nextZoom } from '../../../lib/kitSteps.js';

/**
 * One paired camera as the controller sees it, and the way to ask it
 * for something. Shared by the settings row below and the Techniques
 * panel (./Techniques.jsx), so both show the same state and say "Sent"
 * the same way.
 */
export function useCameraRemote({ pairing, accessToken, onChanged = () => {}, onError = () => {} }) {
  const [asked, setAsked] = useState(null);     // the newest `remote` this screen got back
  const [busy, setBusy] = useState(false);
  const view = controlView({ ...pairing, remote: asked && (!pairing?.remote || asked.seq > pairing.remote.seq) ? asked : pairing?.remote });

  async function send(change) {
    if (busy || !pairing?.id) return false;
    setBusy(true);
    const r = await api('/api/camfeed/pair', { method: 'POST', accessToken, body: { action: 'control', id: pairing.id, change } }).catch(() => ({ ok: false }));
    setBusy(false);
    if (r.ok && r.data?.remote) {
      setAsked(r.data.remote); onChanged();
      // The phone is told to check in at once, and reports back a moment
      // after it has done what was asked: look again then, not in five
      // seconds. A move reports again when it ends, which can be a
      // quarter of a minute later.
      const length = change?.move ? (Number(change.move.durationMs) || 0) + (Number(change.move.leadMs) || 0) : 0;
      for (const ms of [1200, 3000, ...(length ? [length + 1500, length + 4000] : [])]) setTimeout(onChanged, ms);
      return true;
    }
    onError(r.data?.error || 'That did not reach the camera. Try again.');
    return false;
  }
  return { view, send, busy };
}

export default function CameraRemote({ pairing, accessToken, onChanged = () => {}, onError = () => {}, onTechniques = false }) {
  const { view, send, busy } = useCameraRemote({ pairing, accessToken, onChanged, onError });
  if (!view.supported) return <span className="v-muted" style={{ fontSize: 13 }} data-testid={`remote-unsupported-${pairing.id}`}>To control this camera from here, update the Loudentify app on that phone and pair it again.</span>;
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
      {/* 30 or 60 frames a second (Korey, 13 Dec). Drawn for every camera
          whose app reports its rates; 60 is off where the lens has none. */}
      {view.techniques ? (
        <div className="v-board-seg v-board-remote-fps" role="group" aria-label="Frames a second" data-testid={`remote-fps-${pairing.id}`}>
          {FRAME_RATES.map((f) => (
            <button key={f} type="button" aria-pressed={view.fps === f} disabled={busy || (f === 60 && !view.canSmooth)} onClick={() => { if (view.fps !== f) send({ fps: f }); }}
              title={f === 60 ? (view.canSmooth ? 'Smoother. Uses more battery and data.' : 'This lens does not offer 60 frames a second.') : 'Standard'} data-testid={`remote-fps-${f}-${pairing.id}`}>
              {f} fps
            </button>
          ))}
        </div>
      ) : null}
      <span className="v-muted" style={{ fontSize: 13, flex: '1 1 160px' }} role="status" data-testid={`remote-line-${pairing.id}`}>
        {!view.settled ? 'Sent to the phone.' : view.note ? `The camera says: ${view.note}` : !view.canZoom ? 'This lens has no zoom to offer.' : `Zoom ${view.limits.min.toFixed(1)}x to ${view.limits.max.toFixed(1)}x on this lens.`}{view.settled && view.techniques && !view.canSmooth ? ' It does not offer 60 fps.' : ''}{onTechniques ? ' Shot sizes and moves are under Techniques.' : ''}
      </span>
    </div>
  );
}

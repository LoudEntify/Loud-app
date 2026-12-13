'use client';
// components/artist/board/Techniques.jsx — the techniques of one paired
// camera, on the controller.
//
// Korey, 13 Dec 2026: "On the controller's shares all the techniques e.g.
// bop, dolly effects and all other effects we simulated and agreed have
// not been implemented. Implement them."
//
// What is here, each as it was agreed (lib/techniques.js has the dates):
//   SHOT SIZE  Wide, Medium close-up, Close-up, Extreme close-up, made
//              with the phone's own lens.
//   ZOOM       a push in or a pull out, to a chosen zoom, over a chosen
//              time.
//   PAN        left, right, up or down, a little or a lot, over a chosen
//              time.
//   BOP        a preset (Soft, Standard, Hard), a direction, a tempo and
//              a length.
//   DOLLY      the lens runs a zoom set beforehand while the person
//              holding the phone walks; the phone counts them in.
//
// The camera does the move with its own lens. What it could not do, it
// says, and the line under the button repeats it: before this a pan
// below 1.5x did nothing and said nothing.
import { useState } from 'react';
import { useCameraRemote } from './CameraRemote';
import {
  shotSizes, zoomTargets, techniqueMove, techniqueLine, seconds, dollyRange,
  TECHNIQUE_TABS, TECHNIQUE_DEFAULTS, ZOOM_LENGTHS_MS, PAN_LENGTHS_MS, BOP_LENGTHS_MS, DOLLY_LENGTHS_MS,
  PAN_SIZES, PAN_WAYS, BOP_PRESETS, BOP_WAYS, BOP_TEMPOS, BOP_BPM, DOLLY_WAYS,
} from '../../../lib/techniques.js';

function Choice({ label, children }) {
  return (
    <div className="v-board-tech-row">
      <span className="v-board-label">{label}</span>
      <div className="v-board-chips" role="group" aria-label={label}>{children}</div>
    </div>
  );
}

export default function Techniques({ pairing, title = 'camera', accessToken, onChanged = () => {}, onError = () => {} }) {
  const { view, send, busy } = useCameraRemote({ pairing, accessToken, onChanged, onError });
  const [tab, setTab] = useState('zoom');
  const [options, setOptions] = useState(TECHNIQUE_DEFAULTS);
  const set = (kind, patch) => setOptions((o) => ({ ...o, [kind]: { ...o[kind], ...patch } }));
  const id = pairing.id;

  if (!view.supported) return <span className="v-muted" style={{ fontSize: 14 }} data-testid="tech-unsupported">To use techniques on this camera, update the Loudentify app on that phone and pair it again.</span>;

  const at = { limits: view.limits, zoom: view.zoom };
  const sizes = shotSizes(view.limits, view.zoom);
  const targets = zoomTargets(view.limits, view.zoom);
  // A push in with nothing chosen goes to the next step in; the person can choose another.
  const zoomTo = options.zoom.to ?? (targets.find((t) => t.way === 'in') || targets.find((t) => t.way === 'out'))?.zoom ?? null;
  const chosen = tab === 'zoom' ? { ...options.zoom, to: zoomTo } : options[tab];
  const { move, why } = techniqueMove(tab, chosen, at);
  const line = techniqueLine(tab, chosen, at);
  const range = dollyRange(view.limits);
  const doLabel = tab === 'zoom' ? (move && move.to < view.zoom ? 'Pull out' : 'Push in') : tab === 'pan' ? `Pan ${options.pan.direction}` : tab === 'bop' ? 'Bop' : 'Start the dolly';
  const o = options[tab];

  return (
    <div className="v-board-tech" data-testid={`tech-${id}`} data-settled={view.settled ? 'yes' : 'no'}>
      <Choice label="SHOT SIZE">
        {sizes.map((s) => (
          <button key={s.key} type="button" className="v-board-chip" aria-pressed={s.on} disabled={busy || !s.reachable} onClick={() => send({ zoom: s.zoom })}
            title={s.reachable ? `${s.zoom.toFixed(1)}x` : `This lens stops at ${view.limits.max.toFixed(1)}x`} data-testid={`tech-size-${s.key}`}>
            {s.label}
          </button>
        ))}
      </Choice>

      <div className="v-board-seg v-board-tech-tabs" role="group" aria-label="Technique" data-testid="tech-tabs">
        {TECHNIQUE_TABS.map((t) => <button key={t.key} type="button" aria-pressed={tab === t.key} onClick={() => setTab(t.key)} data-testid={`tech-tab-${t.key}`}>{t.label}</button>)}
      </div>

      {tab === 'zoom' ? (
        <>
          <Choice label="TO">
            {targets.map((t) => <button key={t.zoom} type="button" className="v-board-chip" aria-pressed={zoomTo === t.zoom} disabled={t.way === 'here'} onClick={() => set('zoom', { to: t.zoom })} data-testid={`tech-zoom-to-${t.zoom}`}>{t.label}</button>)}
          </Choice>
          <Choice label="OVER">
            {ZOOM_LENGTHS_MS.map((ms) => <button key={ms} type="button" className="v-board-chip" aria-pressed={o.durationMs === ms} onClick={() => set('zoom', { durationMs: ms })} data-testid={`tech-zoom-over-${ms}`}>{seconds(ms)}</button>)}
          </Choice>
        </>
      ) : null}

      {tab === 'pan' ? (
        <>
          <Choice label="WHICH WAY">
            {PAN_WAYS.map((w) => <button key={w.key} type="button" className="v-board-chip" aria-pressed={o.direction === w.key} onClick={() => set('pan', { direction: w.key })} data-testid={`tech-pan-${w.key}`}>{w.label}</button>)}
          </Choice>
          <Choice label="HOW FAR">
            {PAN_SIZES.map((z) => <button key={z.key} type="button" className="v-board-chip" aria-pressed={o.size === z.key} onClick={() => set('pan', { size: z.key })} data-testid={`tech-pan-size-${z.key}`}>{z.label}</button>)}
          </Choice>
          <Choice label="OVER">
            {PAN_LENGTHS_MS.map((ms) => <button key={ms} type="button" className="v-board-chip" aria-pressed={o.durationMs === ms} onClick={() => set('pan', { durationMs: ms })} data-testid={`tech-pan-over-${ms}`}>{seconds(ms)}</button>)}
          </Choice>
        </>
      ) : null}

      {tab === 'bop' ? (
        <>
          <Choice label="FEEL">
            {BOP_PRESETS.map((p) => <button key={p.key} type="button" className="v-board-chip" title={p.note} aria-pressed={o.preset === p.key} onClick={() => set('bop', { preset: p.key })} data-testid={`tech-bop-${p.key}`}>{p.label}</button>)}
          </Choice>
          <Choice label="WHICH WAY">
            {BOP_WAYS.map((w) => <button key={w.key} type="button" className="v-board-chip" aria-pressed={o.direction === w.key} onClick={() => set('bop', { direction: w.key })} data-testid={`tech-bop-way-${w.key}`}>{w.label}</button>)}
          </Choice>
          <Choice label="TEMPO">
            {BOP_TEMPOS.map((b) => <button key={b} type="button" className="v-board-chip" aria-pressed={o.bpm === b} onClick={() => set('bop', { bpm: b })} data-testid={`tech-bop-bpm-${b}`}>{b}</button>)}
            <label className="v-board-tech-bpm">
              <span className="v-sr-only">Beats a minute</span>
              <input type="number" inputMode="numeric" min={BOP_BPM.min} max={BOP_BPM.max} value={o.bpm} onChange={(e) => set('bop', { bpm: Number(e.target.value) || 0 })} onBlur={() => set('bop', { bpm: Math.round(Math.min(BOP_BPM.max, Math.max(BOP_BPM.min, Number(o.bpm) || 120))) })} data-testid="tech-bop-bpm" />
              <span aria-hidden="true">beats a minute</span>
            </label>
          </Choice>
          <Choice label="FOR">
            {BOP_LENGTHS_MS.map((ms) => <button key={ms} type="button" className="v-board-chip" aria-pressed={o.durationMs === ms} onClick={() => set('bop', { durationMs: ms })} data-testid={`tech-bop-for-${ms}`}>{seconds(ms)}</button>)}
          </Choice>
        </>
      ) : null}

      {tab === 'dolly' ? (
        <>
          <Choice label="WHICH WAY">
            {DOLLY_WAYS.map((w) => <button key={w.key} type="button" className="v-board-chip" aria-pressed={o.direction === w.key} disabled={!range.ok} onClick={() => set('dolly', { direction: w.key })} data-testid={`tech-dolly-${w.key}`}>{w.label}, {w.walk}</button>)}
          </Choice>
          <Choice label="OVER">
            {DOLLY_LENGTHS_MS.map((ms) => <button key={ms} type="button" className="v-board-chip" aria-pressed={o.durationMs === ms} disabled={!range.ok} onClick={() => set('dolly', { durationMs: ms })} data-testid={`tech-dolly-over-${ms}`}>{seconds(ms)}</button>)}
          </Choice>
          <span className="v-muted" style={{ fontSize: 13 }}>A dolly is two things at once: the lens zooms and the camera is carried the other way, so you stay the same size and the room behind you moves. Someone has to hold this phone and walk.</span>
        </>
      ) : null}

      <div className="v-row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" className="v-btn v-btn-teal" disabled={busy || !move || !view.techniques} onClick={() => send({ move })} data-testid="tech-do">{busy ? 'Sending' : `${doLabel} on the ${title.toLowerCase()}`}</button>
        <span style={{ fontSize: 14, flex: '1 1 240px', minWidth: 0 }} data-testid="tech-line">{line || why}</span>
      </div>
      <span role="status" style={{ fontSize: 14, color: view.note ? 'var(--orange)' : undefined }} className={view.note ? undefined : 'v-muted'} data-testid="tech-status">
        {!view.techniques ? 'This phone has an older Loudentify app. Update it and pair it again to use these.'
          : !view.settled ? 'Sent to the phone.'
            : view.note ? `The camera says: ${view.note}`
              : `The camera is at ${view.zoom.toFixed(1)}x. Its lens goes from ${view.limits.min.toFixed(1)}x to ${view.limits.max.toFixed(1)}x.`}
      </span>
    </div>
  );
}

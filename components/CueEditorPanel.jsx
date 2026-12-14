'use client';

// components/CueEditorPanel.jsx
// ─────────────────────────────────────────────────────────────
// Cue-Sheet Director (CD-3) -- the per-cue editing UI. Rendered inside
// AudioDeckPanel, right after BackingTrackPanel (which owns the waveform
// + cue markers + the "Drop cue" action). This component is the
// "refine" half of the place-then-refine flow: pick a shot, motion,
// slot_role, and fine-tune the timing for whichever cue is selected,
// then Save.
//
// Purely presentational -- all cue state (the array, load/save network
// calls, trackHash/artistEmail) lives in AudioDeckPanel, which is the
// natural owner since BackingTrackPanel and this panel are siblings that
// both need the same cues array (markers on one side, the editor on the
// other).
//
// PRD: Cue-Sheet Director CD-3
// ─────────────────────────────────────────────────────────────

import { useEffect, useState } from 'react';
import { formatCueTime, NUDGE_STEPS_MS } from '../lib/audio/tracks.js';
import { SHOT_TYPES, CUE_EDITOR_SHOT_KEYS, shotFamilyColor } from '../lib/shotTypes';
import {
  CUE_TECHNIQUE_TABS, CUE_ZOOM_STEPS, SHOT_SIZES, ZOOM_LENGTHS_MS, PAN_WAYS, PAN_SIZES, PAN_LENGTHS_MS,
  BOP_PRESETS, BOP_WAYS, BOP_TEMPOS, BOP_LENGTHS_MS, DOLLY_WAYS, DOLLY_LENGTHS_MS, newTechnique, seconds,
} from '../lib/techniques';
import { CUE_LOOKS, cueExtras } from '../lib/cueTake';

// The options each technique has, as this panel's drop-downs draw them.
const opts = (list, value, label) => list.map((x) => ({ value: value(x), label: label(x) }));
const lengths = (list) => opts(list, (ms) => ms, (ms) => seconds(ms));
const TECHNIQUE_FIELDS = {
  size: [{ key: 'size', label: 'Size', options: opts(SHOT_SIZES, (s) => s.key, (s) => s.label) }],
  zoom: [
    { key: 'to', label: 'To', number: true, options: opts(CUE_ZOOM_STEPS, (z) => z, (z) => `${z.toFixed(1)}x`) },
    { key: 'durationMs', label: 'Over', number: true, options: lengths(ZOOM_LENGTHS_MS) },
  ],
  pan: [
    { key: 'direction', label: 'Way', options: opts(PAN_WAYS, (w) => w.key, (w) => w.label) },
    { key: 'size', label: 'How far', options: opts(PAN_SIZES, (z) => z.key, (z) => z.label) },
    { key: 'durationMs', label: 'Over', number: true, options: lengths(PAN_LENGTHS_MS) },
  ],
  bop: [
    { key: 'preset', label: 'Feel', options: opts(BOP_PRESETS, (x) => x.key, (x) => x.label) },
    { key: 'direction', label: 'Way', options: opts(BOP_WAYS, (w) => w.key, (w) => w.label) },
    { key: 'bpm', label: 'Beats a minute', number: true, options: opts(BOP_TEMPOS, (b) => b, (b) => String(b)) },
    { key: 'durationMs', label: 'For', number: true, options: lengths(BOP_LENGTHS_MS) },
  ],
  dolly: [
    { key: 'direction', label: 'Way', options: opts(DOLLY_WAYS, (w) => w.key, (w) => `${w.label}, ${w.walk}`) },
    { key: 'durationMs', label: 'Over', number: true, options: lengths(DOLLY_LENGTHS_MS) },
  ],
};
import { SLOT_ROLES, FALLBACK_BEHAVIOURS, MOTION_SCALE_CEILING } from '../lib/cueSheetValidation';
import { getSupabase } from '../lib/supabaseClient';

// The nudge steps and the cue formatter are shared, because the app's
// cue editor has to agree with this one about both.
export { NUDGE_STEPS_MS };

// See lib/audio/tracks.js: one definition, and it pads. This one did
// not, so 1:05.00 printed as 1:5.00.
const formatMs = formatCueTime;

const selectStyle = {
  background: '#1a1a19',
  color: '#fdfffc',
  border: '1px solid #3a3a37',
  borderRadius: 6,
  padding: '4px 8px',
  fontSize: 12,
};

const btnStyle = {
  background: '#1a1a19',
  color: '#fdfffc',
  border: '1px solid #3a3a37',
  borderRadius: 6,
  padding: '4px 10px',
  fontSize: 12,
  cursor: 'pointer',
};

// The artist's own clip library, for naming one in a b-roll cue.
//
// Fetched here rather than drilled down from RoomInner through
// BroadcastStage and AudioDeckPanel: RLS (broll_select_own) already
// scopes it to the caller, so it is one query with no props to thread
// through two components that have no other reason to know about clips.
function useBrollClips() {
  const [clips, setClips] = useState([]);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data, error } = await getSupabase()
          .from('broll_clips')
          .select('id, title')
          .order('created_at', { ascending: false });
        if (!cancelled && !error) setClips(data || []);
      } catch {
        // An empty library and an unreadable one look the same here, and
        // both correctly render as "no clips to choose".
      }
    })();
    return () => { cancelled = true; };
  }, []);
  return clips;
}

export default function CueEditorPanel({
  trackReady,
  cues,
  activeCueId,
  fallbackBehaviour,
  dirty,
  saving,
  saveError,
  onSelectCue,
  onUpdateCue,
  onDeleteCue,
  onChangeFallbackBehaviour,
  onSave,
  // ── Named sheets (Product Ruling 2) ──
  //   sheets        — every sheet this artist has for the loaded track
  //   sheetName     — which one is being edited; what SAVE writes to
  //   onLoadSheet   — (name) => void, replaces the editor's contents
  //   onRenameSheet — (name) => void, local only until the next save
  sheets = [],
  sheetName = 'Default',
  onLoadSheet,
  onRenameSheet,
}) {
  // ABOVE the early return, deliberately. `if (!trackReady) return null`
  // is a conditional return, so any hook below it would run on some
  // renders and not others -- which is the "Rendered fewer hooks than
  // expected" crash that took the live page down when Leave was pressed
  // (DECISIONS.md, Phase 0c). Same defect, same file shape, caught here
  // before it could ship rather than after.
  const brollClips = useBrollClips();

  if (!trackReady) return null;

  const sortedCues = [...cues].sort((a, b) => a.timestamp_ms - b.timestamp_ms);
  const activeCue = cues.find((c) => c.id === activeCueId) || null;
  const activeShot = activeCue ? SHOT_TYPES[activeCue.shot_type] : null;
  const activeCategory = activeShot?.category;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, borderTop: '1px solid #3a3a37', paddingTop: 12, marginTop: 4 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ fontSize: 11, letterSpacing: '0.1em', color: '#888780', textTransform: 'uppercase' }}>
          Cue sheet ({cues.length} cue{cues.length === 1 ? '' : 's'})
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 11, color: saveError ? '#e71d36' : dirty ? '#ff9f1c' : '#2ec4b6' }}>
            {saveError ? saveError : saving ? 'Saving…' : dirty ? 'Unsaved changes' : 'Saved'}
          </span>
          <button className="control-btn" onClick={onSave} disabled={saving || !dirty}>
            Save
          </button>
        </div>
      </div>

      {/* ── NAMED SHEETS (Product Ruling 2) ─────────────────────
          An artist keeps several treatments of the same song -- a slow
          version, a festival cut -- and picks one. The plumbing for this
          has existed since the scheduling round (the table has a `name`
          column, the route upserts on it and returns the whole list);
          nothing had ever read it, so every save landed on one sheet
          called "Default" and the library could only hold one.

          Typing a NEW name and pressing Save is "save as": the upsert
          key is (track, artist, name), so a name that does not exist yet
          creates a sheet rather than overwriting one. That is the whole
          save-as affordance -- no second button, and no way to
          accidentally clobber the sheet you loaded. */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#B4B2A9' }}>
          Sheet
          <input
            value={sheetName}
            onChange={(e) => onRenameSheet?.(e.target.value)}
            placeholder="Default"
            style={{ ...selectStyle, width: 130 }}
          />
        </label>
        {sheets.length > 0 && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#B4B2A9' }}>
            Load
            <select
              value=""
              onChange={(e) => { if (e.target.value) onLoadSheet?.(e.target.value); }}
              style={selectStyle}
            >
              <option value="">{sheets.length} saved…</option>
              {sheets.map((sheet) => (
                <option key={sheet.id} value={sheet.name}>
                  {sheet.name} ({(sheet.cues || []).length})
                </option>
              ))}
            </select>
          </label>
        )}
        {dirty && sheets.some((x) => x.name === sheetName) && (
          <span style={{ fontSize: 10.5, color: '#ff9f1c' }}>Saving overwrites “{sheetName}”</span>
        )}
      </div>

      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#B4B2A9' }}>
        Between/after cues
        <select
          value={fallbackBehaviour}
          onChange={(e) => onChangeFallbackBehaviour(e.target.value)}
          style={selectStyle}
        >
          {FALLBACK_BEHAVIOURS.map((v) => (
            <option key={v} value={v}>{v.replace('_', ' ')}</option>
          ))}
        </select>
      </label>

      {sortedCues.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 140, overflowY: 'auto' }}>
          {sortedCues.map((cue) => {
            const isActive = cue.id === activeCueId;
            const color = shotFamilyColor(cue.shot_type);
            return (
              <div
                key={cue.id}
                onClick={() => onSelectCue(cue.id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '4px 8px',
                  borderRadius: 6,
                  cursor: 'pointer',
                  background: isActive ? `${color}22` : 'transparent',
                  border: `1px solid ${isActive ? color : 'transparent'}`,
                }}
              >
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: color, flexShrink: 0 }} />
                <span style={{ fontSize: 12, color: '#fdfffc', fontVariantNumeric: 'tabular-nums' }}>{formatMs(cue.timestamp_ms)}</span>
                <span style={{ fontSize: 12, color: '#B4B2A9' }}>{SHOT_TYPES[cue.shot_type]?.label || cue.shot_type}</span>
                {cueExtras(cue) ? <span style={{ fontSize: 12, color: '#FDFFFC' }} data-testid="cue-extras-line">{cueExtras(cue)}</span> : null}
                <span style={{ fontSize: 11, color: '#55544f' }}>· {cue.slot_role}</span>
              </div>
            );
          })}
        </div>
      )}

      {activeCue && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 10, borderRadius: 8, border: `1px solid ${shotFamilyColor(activeCue.shot_type)}66`, background: '#1a1a19' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 12, color: '#fdfffc', fontVariantNumeric: 'tabular-nums' }}>{formatMs(activeCue.timestamp_ms)}</span>
            <div style={{ display: 'flex', gap: 4 }}>
              {NUDGE_STEPS_MS.map((step) => (
                <button
                  key={step}
                  style={btnStyle}
                  onClick={() => onUpdateCue(activeCue.id, {
                    timestamp_ms: Math.max(0, activeCue.timestamp_ms + step),
                  })}
                >
                  {step > 0 ? `+${step}ms` : `${step}ms`}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#B4B2A9' }}>
              Shot
              <select
                value={activeCue.shot_type}
                onChange={(e) => onUpdateCue(activeCue.id, { shot_type: e.target.value, motion: undefined })}
                style={selectStyle}
              >
                {CUE_EDITOR_SHOT_KEYS.map((key) => (
                  <option key={key} value={key}>{SHOT_TYPES[key].label}</option>
                ))}
              </select>
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#B4B2A9' }}>
              Role
              <select
                value={activeCue.slot_role}
                onChange={(e) => onUpdateCue(activeCue.id, { slot_role: e.target.value })}
                style={selectStyle}
              >
                {SLOT_ROLES.map((role) => (
                  <option key={role} value={role}>{role}</option>
                ))}
              </select>
            </label>

            {/* WHICH clip, for a b-roll cue. Gated on the role the same
                way Direction is gated on pan -- clip_id is a validation
                error on any other role (lib/cueSheetValidation.js), so
                offering it elsewhere would be offering a way to author an
                invalid sheet.

                "(whatever is playing)" is a real option, not a null
                state: a cue with no clip_id cuts to a clip already on
                air and falls back if there is none, which is a
                legitimate thing to want for a sheet that expects the
                artist to cue manually. */}
            {activeCue.slot_role === 'broll' && (
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#B4B2A9' }}>
                Clip
                <select
                  value={activeCue.clip_id || ''}
                  onChange={(e) => onUpdateCue(activeCue.id, { clip_id: e.target.value || undefined })}
                  style={selectStyle}
                >
                  <option value="">(whatever is playing)</option>
                  {brollClips.map((clip) => (
                    <option key={clip.id} value={clip.id}>{clip.title || 'Untitled clip'}</option>
                  ))}
                </select>
              </label>
            )}

            {activeCue.shot_type === 'pan' && (
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#B4B2A9' }}>
                Direction
                <select
                  value={activeCue.motion?.direction || SHOT_TYPES.pan.paramOptions.direction[0]}
                  onChange={(e) => onUpdateCue(activeCue.id, { motion: { ...activeCue.motion, direction: e.target.value } })}
                  style={selectStyle}
                >
                  {SHOT_TYPES.pan.paramOptions.direction.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </label>
            )}

            {activeCue.shot_type === 'dolly' && (
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#B4B2A9', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={!!activeCue.motion?.vertigo}
                  onChange={(e) => onUpdateCue(activeCue.id, { motion: { ...activeCue.motion, vertigo: e.target.checked } })}
                />
                Vertigo
              </label>
            )}

            {(activeCategory === 'moving' || activeCategory === 'physical') && (
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#B4B2A9' }}>
                Scale (≤ {MOTION_SCALE_CEILING}x)
                <input
                  type="number"
                  min={0.1}
                  max={MOTION_SCALE_CEILING}
                  step={0.05}
                  value={activeCue.motion?.scale ?? ''}
                  placeholder="default"
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (raw === '') {
                      const { scale, ...rest } = activeCue.motion || {};
                      onUpdateCue(activeCue.id, { motion: Object.keys(rest).length ? rest : undefined });
                      return;
                    }
                    const clamped = Math.min(MOTION_SCALE_CEILING, Math.max(0.1, Number(raw)));
                    onUpdateCue(activeCue.id, { motion: { ...activeCue.motion, scale: clamped } });
                  }}
                  style={{ ...selectStyle, width: 60 }}
                />
              </label>
            )}

            {/* ── TECHNIQUE AND LOOK ON THE CUE (14 Dec 2026) ─────────
                Korey: "is the techniques included in the cue sheet too?"
                What the camera does when this cue cuts to it, done by a
                phone's own lens (lib/techniques.js, the same lists as the
                studio board's Techniques section), and the colour grade
                it wears. A clip from the library has neither. */}
            {activeCue.slot_role !== 'broll' && (
              <>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#B4B2A9' }}>
                  Technique
                  <select
                    data-testid="cue-technique"
                    value={activeCue.technique?.kind || ''}
                    onChange={(e) => onUpdateCue(activeCue.id, { technique: e.target.value ? newTechnique(e.target.value) : undefined })}
                    style={selectStyle}
                  >
                    <option value="">None</option>
                    {CUE_TECHNIQUE_TABS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
                  </select>
                </label>
                {activeCue.technique && TECHNIQUE_FIELDS[activeCue.technique.kind].map((f) => (
                  <label key={f.key} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#B4B2A9' }}>
                    {f.label}
                    <select
                      data-testid={`cue-technique-${f.key}`}
                      value={String(activeCue.technique[f.key])}
                      onChange={(e) => onUpdateCue(activeCue.id, { technique: { ...activeCue.technique, [f.key]: f.number ? Number(e.target.value) : e.target.value } })}
                      style={selectStyle}
                    >
                      {f.options.map((o) => <option key={o.value} value={String(o.value)}>{o.label}</option>)}
                    </select>
                  </label>
                ))}
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#B4B2A9' }}>
                  Look
                  <select
                    data-testid="cue-look"
                    value={activeCue.look || ''}
                    onChange={(e) => onUpdateCue(activeCue.id, { look: e.target.value || undefined })}
                    style={selectStyle}
                  >
                    <option value="">Leave as it is</option>
                    {CUE_LOOKS.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}
                  </select>
                </label>
              </>
            )}

            <button style={{ ...btnStyle, color: '#e71d36', borderColor: '#e71d36', marginLeft: 'auto' }} onClick={() => onDeleteCue(activeCue.id)}>
              Delete
            </button>
          </div>
        </div>
      )}

      {cues.length === 0 && (
        <p style={{ fontSize: 11, color: '#55544f', margin: 0 }}>
          Press Play or Pause on the track above, then "Drop cue" to place your first cue at the playhead.
        </p>
      )}
    </div>
  );
}

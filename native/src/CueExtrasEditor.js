// What a cue does besides cutting: a technique on the camera it cuts
// to, and the look that camera wears.
//
// Korey, 14 Dec 2026: "is the techniques included in the cue sheet
// too?" Until then a cue was a cut and nothing else. Agreed on 12 Oct
// ("any saved cue calls the exact settings made for that cue"), 21 Oct
// (the bop is set "when setting a cue, choosing the direction and how
// many seconds it runs") and 1 Dec (cues include "all the shots and
// the colour grade type").
//
// The lists and the checks are lib/techniques.js, the same ones the
// controller's Techniques section uses, so a bop cued here is the bop
// a press there would do. Nothing here talks to a camera: the cue is
// saved with what was chosen, and the lens is asked when the cue fires
// in the show.
import { View } from 'react-native';
import { Text } from './ui/Text';
import { Chip, color, face, space, text } from './ui';
import {
  CUE_TECHNIQUE_TABS, CUE_ZOOM_STEPS, SHOT_SIZES, ZOOM_LENGTHS_MS, PAN_WAYS, PAN_SIZES, PAN_LENGTHS_MS,
  BOP_PRESETS, BOP_WAYS, BOP_TEMPOS, BOP_LENGTHS_MS, DOLLY_WAYS, DOLLY_LENGTHS_MS, newTechnique, seconds,
} from '@loud/lib/techniques.js';
import { CUE_LOOKS } from '@loud/lib/cueTake.js';

function Choices({ label, children }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 13, letterSpacing: 0.6, color: color.ink }}>{label}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }} accessibilityRole="radiogroup" accessibilityLabel={label}>{children}</View>
    </View>
  );
}

/**
 * `cue` is the cue being changed. `onChange({ technique })` or
 * `onChange({ look })`; null takes it off. `id` keeps testIDs apart.
 */
export function CueExtrasEditor({ cue, onChange, id = '0' }) {
  const t = cue.technique || null;
  const set = (patch) => onChange({ technique: { ...t, ...patch } });
  return (
    <View style={{ gap: space.m, paddingTop: 4, paddingBottom: 12 }} testID={`cue-extras-${id}`}>
      <Choices label="TECHNIQUE">
        <Chip selected={!t} onPress={() => onChange({ technique: null })} testID={`cue-tech-none-${id}`}>None</Chip>
        {CUE_TECHNIQUE_TABS.map((k) => (
          <Chip key={k.key} selected={t?.kind === k.key} onPress={() => { if (t?.kind !== k.key) onChange({ technique: newTechnique(k.key) }); }} testID={`cue-tech-${k.key}-${id}`}>{k.label}</Chip>
        ))}
      </Choices>

      {t?.kind === 'size' ? (
        <Choices label="SHOT SIZE">
          {SHOT_SIZES.map((s) => <Chip key={s.key} selected={t.size === s.key} onPress={() => set({ size: s.key })} testID={`cue-size-${s.key}-${id}`}>{s.label}</Chip>)}
        </Choices>
      ) : null}

      {t?.kind === 'zoom' ? (
        <>
          <Choices label="TO">
            {CUE_ZOOM_STEPS.map((z) => <Chip key={z} selected={t.to === z} onPress={() => set({ to: z })} testID={`cue-zoom-to-${z}-${id}`}>{`${z.toFixed(1)}x`}</Chip>)}
          </Choices>
          <Choices label="OVER">
            {ZOOM_LENGTHS_MS.map((ms) => <Chip key={ms} selected={t.durationMs === ms} onPress={() => set({ durationMs: ms })} testID={`cue-zoom-over-${ms}-${id}`}>{seconds(ms)}</Chip>)}
          </Choices>
        </>
      ) : null}

      {t?.kind === 'pan' ? (
        <>
          <Choices label="WHICH WAY">
            {PAN_WAYS.map((w) => <Chip key={w.key} selected={t.direction === w.key} onPress={() => set({ direction: w.key })} testID={`cue-pan-${w.key}-${id}`}>{w.label}</Chip>)}
          </Choices>
          <Choices label="HOW FAR">
            {PAN_SIZES.map((z) => <Chip key={z.key} selected={t.size === z.key} onPress={() => set({ size: z.key })} testID={`cue-pan-size-${z.key}-${id}`}>{z.label}</Chip>)}
          </Choices>
          <Choices label="OVER">
            {PAN_LENGTHS_MS.map((ms) => <Chip key={ms} selected={t.durationMs === ms} onPress={() => set({ durationMs: ms })} testID={`cue-pan-over-${ms}-${id}`}>{seconds(ms)}</Chip>)}
          </Choices>
        </>
      ) : null}

      {t?.kind === 'bop' ? (
        <>
          <Choices label="FEEL">
            {BOP_PRESETS.map((p) => <Chip key={p.key} selected={t.preset === p.key} onPress={() => set({ preset: p.key })} testID={`cue-bop-${p.key}-${id}`}>{p.label}</Chip>)}
          </Choices>
          <Choices label="WHICH WAY">
            {BOP_WAYS.map((w) => <Chip key={w.key} selected={t.direction === w.key} onPress={() => set({ direction: w.key })} testID={`cue-bop-way-${w.key}-${id}`}>{w.label}</Chip>)}
          </Choices>
          <Choices label="BEATS A MINUTE">
            {BOP_TEMPOS.map((b) => <Chip key={b} selected={t.bpm === b} onPress={() => set({ bpm: b })} testID={`cue-bop-bpm-${b}-${id}`}>{String(b)}</Chip>)}
          </Choices>
          <Choices label="FOR">
            {BOP_LENGTHS_MS.map((ms) => <Chip key={ms} selected={t.durationMs === ms} onPress={() => set({ durationMs: ms })} testID={`cue-bop-for-${ms}-${id}`}>{seconds(ms)}</Chip>)}
          </Choices>
        </>
      ) : null}

      {t?.kind === 'dolly' ? (
        <>
          <Choices label="WHICH WAY">
            {DOLLY_WAYS.map((w) => <Chip key={w.key} selected={t.direction === w.key} onPress={() => set({ direction: w.key })} testID={`cue-dolly-${w.key}-${id}`}>{w.label}</Chip>)}
          </Choices>
          <Choices label="OVER">
            {DOLLY_LENGTHS_MS.map((ms) => <Chip key={ms} selected={t.durationMs === ms} onPress={() => set({ durationMs: ms })} testID={`cue-dolly-over-${ms}-${id}`}>{seconds(ms)}</Chip>)}
          </Choices>
          <Text style={text.supporting}>Someone has to hold that camera. It counts them in, then they {DOLLY_WAYS.find((w) => w.key === t.direction)?.walk} while the lens moves.</Text>
        </>
      ) : null}

      {t && (t.kind === 'pan' || t.kind === 'bop') ? <Text style={text.supporting}>A camera wider than 1.5x moves in to 1.5x first, so there is room to move.</Text> : null}

      <Choices label="LOOK">
        <Chip selected={!cue.look} onPress={() => onChange({ look: null })} testID={`cue-look-keep-${id}`}>Leave as it is</Chip>
        {CUE_LOOKS.map((l) => <Chip key={l.key} selected={cue.look === l.key} onPress={() => onChange({ look: l.key })} testID={`cue-look-${l.key}-${id}`}>{l.label}</Chip>)}
      </Choices>
    </View>
  );
}

// lib/audio/chainGroups.js — how the seven vocal controls are grouped and
// read out on a settings screen.
//
// The groups and their sentences are the phone's (native/app/settings/
// audio.js GROUPS), so Settings, Audio says the same thing on both. A
// test compares them (tests/audio-settings-web.test.mjs).
import { controlFor } from './chain.js';

export const CHAIN_GROUPS = Object.freeze([
  { title: 'Input', note: 'How hot the microphone runs before anything touches it.', of: ['inputDb'] },
  { title: 'Clean-up', note: 'Cuts handling rumble and stage thump without thinning your voice.', of: ['highpass'] },
  { title: 'Compression', note: 'Holds your loudest and quietest words closer together, so a phrase sung softly still carries.', of: ['threshold', 'ratio', 'gainDb'] },
  { title: 'Space', note: 'A little room around the voice. Subtle: a phone microphone sounds dry, not like a hall.', of: ['reverbMix'] },
  { title: 'Output', note: 'The level that leaves for the broadcast.', of: ['outputDb'] },
]);

/** The value as the artist should read it, in the unit the control publishes. */
export function readOut(key, value) {
  const c = controlFor(key);
  if (!c) return String(value);
  if (key === 'reverbMix') return `${Math.round(value * 100)}%`;
  const n = c.step < 1 ? Number(value).toFixed(1) : String(Math.round(value));
  return c.unit ? `${n}${c.unit.startsWith(':') ? '' : ' '}${c.unit}` : n;
}

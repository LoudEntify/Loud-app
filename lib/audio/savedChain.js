// lib/audio/savedChain.js — the artist's saved vocal settings, on the website.
//
// Korey, 7 Dec 2026: "Every thing should be functioning properly and in
// sync with the mobile app and the staging data base."
//
// The phone has saved an artist's vocal settings since November (seven
// numbers and the effects switch, Settings, Audio, stored in
// audio_settings through /api/artist/audio). The website built its chain
// at the preset every time and never read them, so a sound tuned on the
// phone was not the sound of a show run from a computer. This file is
// the reading: when the website builds a chain, it is tuned to what the
// artist saved.
//
// Three rules.
//   1. Only a saved row tunes a chain. An artist who has saved nothing
//      gets the chain exactly as before: the preset, effects off.
//   2. A chain that has already been tuned is left alone. Kit Check's
//      chain goes into the show as the artist left it.
//   3. Nothing here can stop a show. A read that fails, or arrives after
//      the chain has gone, changes nothing and throws nothing.
import { normaliseChain, isPreset, CONTROL_KEYS } from './chain.js';

/** GET the saved settings. `{ settings, saved }`, or null when they could not be read. */
export async function readSavedChain({ accessToken, fetchImpl = globalThis.fetch } = {}) {
  if (!accessToken || typeof fetchImpl !== 'function') return null;
  try {
    const r = await fetchImpl('/api/artist/audio', { headers: { authorization: `Bearer ${accessToken}` } });
    if (!r.ok) return null;
    const body = await r.json();
    return { settings: normaliseChain(body?.settings), saved: Boolean(body?.saved) };
  } catch { return null; }
}

/** PUT the settings. `{ ok, settings }`. */
export async function writeSavedChain({ accessToken, settings, fetchImpl = globalThis.fetch } = {}) {
  if (!accessToken || typeof fetchImpl !== 'function') return { ok: false };
  try {
    const r = await fetchImpl('/api/artist/audio', { method: 'PUT', headers: { 'content-type': 'application/json', authorization: `Bearer ${accessToken}` }, body: JSON.stringify({ settings: normaliseChain(settings) }) });
    if (!r.ok) return { ok: false };
    const body = await r.json().catch(() => ({}));
    return { ok: true, settings: normaliseChain(body?.settings ?? settings) };
  } catch { return { ok: false }; }
}

/**
 * Tune a chain that has just been built.
 *
 * `host` is lib/audioHost.js's (getAudioHost, setHostChain) and `apply`
 * is lib/audioProcessing.js's applyChainSettings; both are passed in so
 * this file has no Web Audio in it and is tested without a browser.
 *
 * `carry` is the settings that were in force on the chain this one
 * replaces (a different microphone was chosen): they come across, so a
 * knob the artist has just moved is not put back.
 *
 * Returns what was applied, or null when nothing was.
 */
export async function tuneNewChain({ accessToken, carry = null, getHost, setHostChain, apply, read = readSavedChain } = {}) {
  const before = getHost?.();
  if (!before?.nodes) return null;
  if (before.chain) return null;                    // rule 2
  const nodes = before.nodes;
  let settings = carry ? normaliseChain(carry) : null;
  if (!settings) {
    const got = await read({ accessToken });
    if (!got?.saved) return null;                   // rule 1
    settings = got.settings;
  }
  const now = getHost();
  if (now?.nodes !== nodes || now.chain) return null;   // the chain went, or something tuned it while we read
  try { apply(nodes, settings); } catch { return null; } // rule 3
  setHostChain(settings);
  return settings;
}

/** The seven numbers of a settings object, without the switches: what the desk's knobs hold. */
export function knobValues(chain) {
  const s = normaliseChain(chain);
  return Object.fromEntries(CONTROL_KEYS.map((k) => [k, s[k]]));
}

/** One line for a settings row. */
export function chainLine(read) {
  if (!read) return '';
  if (!read.saved) return 'Preset';
  return isPreset(read.settings) && !read.settings.effectsOn ? 'Preset' : read.settings.effectsOn ? 'Your settings, effects on' : 'Your settings, effects off';
}

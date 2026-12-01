// lib/kitSetup.js
// ─────────────────────────────────────────────────────────────
// A saved kit check: everything an artist set, kept under a name they
// chose, to start the next show from.
//
// Korey, 1 Dec: "the ability to save all the settings made in kit
// check to be used for other shows. Save with editable name and
// date/time stamp."
//
// This file is the shape and the rules: what a setup holds, what a
// name may be, what the list does when one is added, renamed or
// removed, and the lines that tell the artist what is in it. Where it
// is kept is the app's business (native/src/kitSetups.js keeps it on
// the device). Imports nothing.
//
// ── WHY IT IS KEPT ON THE DEVICE ──────────────────────────────
// Most of what is in a setup is about THIS device: which way its lens
// points, how far it is zoomed, how late these earphones run on it.
// The same artist on a laptop has different answers to all three. A
// setup that followed the account would be wrong on every device but
// the one that made it. (The headphone delay is kept on the device for
// the same reason: lib/audio/sync.js.)
// ─────────────────────────────────────────────────────────────

import { normaliseFps } from './camera/frameRate.js';

export const SETUP_NAME_MAX = 40;
/** More than this and the list stops being a list an artist can read. */
export const SETUPS_MAX = 12;
export const SETUP_VERSION = 1;

const FACINGS = ['back', 'front'];
const HEADPHONES = ['wired', 'bluetooth'];

/** A name as it will be stored: one line, no doubled spaces, not too long. */
export function cleanSetupName(name) {
  if (typeof name !== 'string') return '';
  return name.replace(/\s+/g, ' ').trim().slice(0, SETUP_NAME_MAX).trim();
}

/** The name the box starts with, so Save works without typing. */
export function defaultSetupName({ place = null, cameraCount = 1 } = {}) {
  const n = Math.max(1, Math.floor(Number(cameraCount) || 1));
  const cams = n === 1 ? 'one camera' : n === 2 ? 'two cameras' : `${n} cameras`;
  const where = cleanSetupName(place || '') || 'My setup';
  return cleanSetupName(`${where}, ${cams}`);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = (n) => String(n).padStart(2, '0');

/**
 * "1 Dec 2026, 11:20", in the device's own time zone. Written out by
 * hand rather than through Intl: the phone's JavaScript engine does not
 * always carry every locale, and a stamp that prints differently on two
 * phones is a stamp people stop trusting.
 */
export function stampText(ms) {
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${two(d.getHours())}:${two(d.getMinutes())}`;
}

export const stampLine = (ms) => (Number.isFinite(ms) ? `Saved ${stampText(ms)}` : '');

const num = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

/** The camera part, with anything odd put back to the plain answer. */
export function normaliseCameraPrefs(raw) {
  const c = raw && typeof raw === 'object' ? raw : {};
  return {
    facing: FACINGS.includes(c.facing) ? c.facing : 'back',
    zoom: Math.min(10, Math.max(1, Math.round(num(c.zoom, 1) * 10) / 10)),
    flip: Boolean(c.flip),
    turned: Boolean(c.turned),
    // 30, or 60 where the artist chose it. Whether this lens can hold
    // 60 is decided when the camera opens (lib/camera/frameRate.js): a
    // saved 60 on a lens that cannot is simply run at 30.
    fps: normaliseFps(c.fps),
  };
}

export const DEFAULT_CAMERA_PREFS = Object.freeze(normaliseCameraPrefs(null));

/**
 * A stored setup made safe to use, or null when it cannot be one. A
 * setup read back from storage is treated as something a stranger
 * wrote: every field is checked, and a field that is wrong is dropped
 * rather than applied.
 */
export function normaliseSetup(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = typeof raw.id === 'string' && raw.id ? raw.id : null;
  const name = cleanSetupName(raw.name);
  const savedAt = num(raw.savedAt, NaN);
  if (!id || !name || !Number.isFinite(savedAt)) return null;

  const t = raw.track && typeof raw.track === 'object' && typeof raw.track.id === 'string' && raw.track.id ? raw.track : null;
  const d = raw.delay && typeof raw.delay === 'object' && Number.isFinite(Number(raw.delay.ms)) ? raw.delay : null;
  const cams = raw.cameras && typeof raw.cameras === 'object' ? raw.cameras : {};

  return {
    v: SETUP_VERSION,
    id,
    name,
    savedAt,
    camera: normaliseCameraPrefs(raw.camera),
    cameras: {
      count: Math.max(1, Math.floor(num(cams.count, 1))),
      openingCut: typeof cams.openingCut === 'string' && cams.openingCut ? cams.openingCut : null,
    },
    // The artist's sound settings exactly as the server gave them. This
    // file does not know their shape and must not: lib/audio/chain.js
    // normalises them again when they are put back.
    sound: raw.sound && typeof raw.sound === 'object' ? raw.sound : null,
    track: t ? {
      id: t.id,
      title: typeof t.title === 'string' && t.title.trim() ? t.title.trim() : 'Untitled track',
      sha256: typeof t.sha256 === 'string' && t.sha256 ? t.sha256 : null,
      cueSheetId: typeof t.cueSheetId === 'string' && t.cueSheetId ? t.cueSheetId : null,
      cueSheetName: typeof t.cueSheetName === 'string' && t.cueSheetName.trim() ? t.cueSheetName.trim() : null,
    } : null,
    headphones: HEADPHONES.includes(raw.headphones) ? raw.headphones : null,
    delay: d ? { ms: Math.max(0, Math.round(Number(d.ms))), at: Number.isFinite(Number(d.at)) ? Number(d.at) : null } : null,
  };
}

/** A new setup from what kit check holds right now. Null when it has no usable name. */
export function newSetup({ id, name, nowMs = Date.now(), camera, cameras, sound, track, headphones, delay } = {}) {
  return normaliseSetup({ id, name, savedAt: nowMs, camera, cameras, sound, track, headphones, delay });
}

/**
 * "What is saved", as lines an artist can check at a glance. The same
 * lines are shown before saving and beside a saved setup, so what the
 * sheet promised is what the list shows.
 */
export function describeSetup(setup) {
  const s = normaliseSetup(setup);
  if (!s) return [];
  const lines = [];
  const c = s.camera;
  lines.push(`Camera: ${c.facing}, ${c.zoom.toFixed(1)}x${c.flip ? ', flipped' : ''}${c.turned ? ', turned over' : ''}`);
  lines.push(s.cameras.count === 1 ? '1 camera' : `${s.cameras.count} cameras and which one opens the show`);
  if (s.sound) lines.push('Your sound settings');
  if (s.track) lines.push(`Track: ${s.track.title}${s.track.cueSheetName ? `, cue sheet ${s.track.cueSheetName}` : ''}`);
  else lines.push('No backing track');
  if (s.delay) lines.push(`Headphone delay: ${s.delay.ms} ms${s.headphones ? `, ${s.headphones}` : ''}`);
  else if (s.headphones) lines.push(`Earphones: ${s.headphones}`);
  return lines;
}

/** The stored list made safe: valid setups only, newest first, no repeats, capped. */
export function normaliseSetups(list) {
  const seen = new Set();
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const s = normaliseSetup(raw);
    if (!s || seen.has(s.id)) continue;
    seen.add(s.id);
    out.push(s);
  }
  out.sort((a, b) => b.savedAt - a.savedAt);
  return out.slice(0, SETUPS_MAX);
}

/** Add one. Newest first; past the cap, the oldest goes. */
export function addSetup(list, setup) {
  const s = normaliseSetup(setup);
  if (!s) return normaliseSetups(list);
  return normaliseSetups([s, ...(Array.isArray(list) ? list : []).filter((x) => x?.id !== s.id)]);
}

/**
 * Rename one. The date and time stay as they were: they say when the
 * settings were captured, and a new name does not change that. An empty
 * name changes nothing.
 */
export function renameSetup(list, id, name) {
  const clean = cleanSetupName(name);
  const all = normaliseSetups(list);
  if (!clean) return all;
  return all.map((s) => (s.id === id ? { ...s, name: clean } : s));
}

export function removeSetup(list, id) {
  return normaliseSetups(list).filter((s) => s.id !== id);
}

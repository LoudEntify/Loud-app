// lib/deviceChoice.js — which camera, microphone (or sound card) and
// speakers this browser uses, and how that choice is kept.
//
// Korey, 7 Dec 2026: "ability to choose sound card and camera from web
// browser." A computer usually has several of each: a laptop camera and a
// USB one, a built-in microphone and an audio interface, speakers and
// earphones. Until now the website took whatever the browser offered
// first, in Kit Check and in the show, and said nothing about which.
//
// The choice belongs to this browser on this computer, not the account:
// a device id means nothing on another machine. So it is kept in the
// browser's own storage, the way the phone keeps its headphone delay on
// the handset (native/src/headphoneDelay.js gives the same reason).
//
// Three places read it, and must read it the same way: Kit Check, the
// show (lib/artistPublish.js) and Settings. That is why it is one file.
//
// The rules are pure and take the storage as an argument, so they run in
// plain Node (tests/device-choice.test.mjs).

export const DEVICE_CHOICE_KEY = 'loud.deviceChoice.v1';
export const KINDS = Object.freeze({ camera: 'videoinput', mic: 'audioinput', output: 'audiooutput' });

const idOrNull = (v) => (typeof v === 'string' && v.trim() && v.length <= 256 ? v : null);

/** Whatever was stored, as a choice: three ids or nulls, nothing else. */
export function normaliseChoice(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return { cameraId: idOrNull(r.cameraId), micId: idOrNull(r.micId), outputId: idOrNull(r.outputId) };
}

export function readChoice(storage) {
  try { return normaliseChoice(JSON.parse(storage?.getItem(DEVICE_CHOICE_KEY) || 'null')); } catch { return normaliseChoice(null); }
}

/** Store a change and return the whole choice. A storage that refuses is not an error: the choice lasts the visit. */
export function writeChoice(storage, change) {
  const next = normaliseChoice({ ...readChoice(storage), ...(change || {}) });
  try { storage?.setItem(DEVICE_CHOICE_KEY, JSON.stringify(next)); } catch { /* private mode, full disk */ }
  return next;
}

/**
 * What the browser listed, sorted into the three kinds. The browser's
 * "default" and "communications" entries are aliases of a real device
 * and are left out, or every list would name one microphone twice.
 */
export function groupDevices(list) {
  const real = (Array.isArray(list) ? list : []).filter((d) => d && d.deviceId !== 'default' && d.deviceId !== 'communications');
  const of = (kind) => real.filter((d) => d.kind === kind);
  return { cameras: of(KINDS.camera), mics: of(KINDS.mic), outputs: of(KINDS.output) };
}

const KIND_WORD = Object.freeze({ videoinput: 'Camera', audioinput: 'Microphone', audiooutput: 'Speakers' });

/**
 * A device's name for a list. Browsers hide names until a permission is
 * given, and then some add a hardware id in brackets at the end, which
 * nobody chose a microphone by.
 */
export function deviceLabel(device, index = 0) {
  const label = String(device?.label || '').replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, '').trim();
  return label || `${KIND_WORD[device?.kind] || 'Device'} ${index + 1}`;
}

/**
 * The device to use: the one chosen if it is still plugged in, otherwise
 * the first the browser lists. Returns { device, missing } where
 * `missing` is true when a choice had been made and is not here now, so
 * the screen can say the interface is unplugged and not swap silently.
 */
export function pickDevice(list, wantedId) {
  const devices = Array.isArray(list) ? list : [];
  const found = wantedId ? devices.find((d) => d.deviceId === wantedId) : null;
  return { device: found || devices[0] || null, missing: Boolean(wantedId) && !found && devices.length > 0 };
}

/**
 * The constraint to ask the browser with. `exact` when a device was
 * chosen, so the browser cannot hand back a different one and let the
 * artist think their interface is live; nothing when no choice was made.
 */
export function deviceConstraint(deviceId) {
  return deviceId ? { deviceId: { exact: deviceId } } : {};
}

/** One line for a settings row: "USB Audio CODEC" or "The browser's first microphone". */
export function choiceLine(list, wantedId, kind) {
  const { device, missing } = pickDevice(list, wantedId);
  const word = (KIND_WORD[kind] || 'device').toLowerCase();
  if (missing) return `Your chosen ${word} is not plugged in`;
  if (!device) return `No ${word} found`;
  return wantedId ? deviceLabel(device) : `${deviceLabel(device)} (the browser's first)`;
}

/** Can this browser send sound to a chosen output? Chrome and Edge can; Safari and Firefox cannot yet. */
export const canChooseOutput = (audioContext) => Boolean(audioContext && typeof audioContext.setSinkId === 'function');

// ── Saved setups, on this browser ──────────────────────────────
//
// The phone saves a kit check setup to the handset (lib/kitSetup.js): its
// lens, its zoom, its measured headphone delay. A computer's setup is a
// different list of things: which camera, which microphone or sound
// card, where the sound plays, which earphones. So it is a different
// record, kept the same way, for the same reason: it describes this
// machine, and would be wrong on any other.

export const WEB_SETUPS_KEY = 'loud.webKitSetups.v1';
export const WEB_SETUPS_MAX = 12;
const text = (v, max = 80) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

/** A stored setup made safe to use, or null. Read back from storage as if a stranger wrote it. */
export function normaliseWebSetup(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = text(raw.id, 64); const name = text(raw.name, 40); const savedAt = Number(raw.savedAt);
  if (!id || !name || !Number.isFinite(savedAt)) return null;
  return {
    id, name, savedAt,
    ...normaliseChoice(raw),
    cameraLabel: text(raw.cameraLabel), micLabel: text(raw.micLabel), outputLabel: text(raw.outputLabel),
    earphones: raw.earphones === 'wired' || raw.earphones === 'bluetooth' ? raw.earphones : null,
  };
}

/** The list: valid ones only, newest first, no more than WEB_SETUPS_MAX. */
export function normaliseWebSetups(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).map(normaliseWebSetup).filter((s) => s && !seen.has(s.id) && seen.add(s.id)).sort((a, b) => b.savedAt - a.savedAt).slice(0, WEB_SETUPS_MAX);
}

export const addWebSetup = (list, setup) => normaliseWebSetups([setup, ...(Array.isArray(list) ? list : [])]);
export const removeWebSetup = (list, id) => normaliseWebSetups((Array.isArray(list) ? list : []).filter((s) => s?.id !== id));

/** "Saved 7 Dec, 19:40". The default name: an artist saving a setup is mid-rehearsal, not naming files. */
export function webSetupName(ms) {
  const d = new Date(ms);
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `Saved ${d.getDate()} ${MONTHS[d.getMonth()]}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** What a saved setup holds, as one line. */
export function describeWebSetup(setup) {
  const s = normaliseWebSetup(setup);
  if (!s) return '';
  const parts = [];
  parts.push(`Camera: ${s.cameraLabel || "the browser's first"}`);
  parts.push(`Microphone: ${s.micLabel || "the browser's first"}`);
  if (s.outputId) parts.push(`Sound to: ${s.outputLabel || 'a chosen output'}`);
  if (s.earphones) parts.push(s.earphones === 'wired' ? 'Wired earphones' : 'Bluetooth earphones');
  return parts.join(' · ');
}

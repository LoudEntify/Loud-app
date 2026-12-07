// lib/pairedDevices.js — the devices paired to an artist, as Settings on
// the website lists them.
//
// Korey, 7 Dec 2026: the website's Settings "should be more robust and be
// able to manage connected device as well."
//
// The rows come from POST /api/camfeed/pair { action: 'list' }, the same
// list the phone's Settings, Devices reads. This file turns each row into
// what a person needs to know about it: what it is, whether it is there
// now, and what to do about it. Pure, so it is tested without a browser
// (tests/paired-devices.test.mjs).
//
// "There now" is the two-minute rule (lib/pairingLiveness.js), the one
// the camera limit counts by: a camera tells the server it is alive every
// few seconds, so two minutes of silence is a device that has been closed.
import { PAIRING_PRESENT_MS } from './pairingLiveness.js';
import { roleMeta, isCameraRole } from './rig.js';
import { spacedCode } from './cameraLink.js';

export const DEVICE_STATES = Object.freeze(['connected', 'away', 'waiting', 'expired']);
const ORDER = { connected: 0, away: 1, waiting: 2, expired: 3 };
const time = (v) => { const t = v ? new Date(v).getTime() : NaN; return Number.isFinite(t) ? t : null; };

/** "today at 14:05", "yesterday at 09:30", "3 Dec at 21:10". */
export function whenLine(at, now = Date.now()) {
  const t = time(at); if (t == null) return '';
  const d = new Date(t); const n = new Date(now);
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(n) - day(d)) / 86400000);
  if (days === 0) return `today at ${hm}`;
  if (days === 1) return `yesterday at ${hm}`;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d.getDate()} ${months[d.getMonth()]} at ${hm}`;
}

/** One row of the list payload, as a line on the screen. */
export function deviceRow(pairing, now = Date.now()) {
  if (!pairing || !pairing.id) return null;
  const meta = roleMeta(pairing.role);
  const camera = meta ? isCameraRole(pairing.role) : true;   // a row from before roles existed is a camera
  const title = meta ? meta.label : 'Camera';
  // The code is written with a space that does not break, so it is never split across two lines.
  const base = { id: pairing.id, role: pairing.role || null, kind: camera ? 'camera' : 'panel', title, code: pairing.code ? spacedCode(pairing.code).replace(/ /g, '\u00a0') : '', inShow: pairing.context === 'show' };
  const pairedAt = time(pairing.pairedAt);
  if (pairedAt == null) {
    const expires = time(pairing.expiresAt);
    if (expires == null || expires <= now) return { ...base, state: 'expired', line: 'This code ran out before a device used it.' };
    return { ...base, state: 'waiting', line: `Waiting for a device to use code ${base.code}.` };
  }
  const seen = time(pairing.lastSeenAt) ?? pairedAt;
  if (now - seen < PAIRING_PRESENT_MS) return { ...base, state: 'connected', line: base.inShow ? 'Connected, in a show.' : 'Connected.' };
  return { ...base, state: 'away', line: `Not connected. Last seen ${whenLine(seen, now)}.` };
}

/** Every row, the ones that are there first. */
export function deviceRows(pairings, now = Date.now()) {
  return (Array.isArray(pairings) ? pairings : []).map((p) => deviceRow(p, now)).filter(Boolean)
    .sort((a, b) => ORDER[a.state] - ORDER[b.state]);
}

/** The jobs held by cameras that are there now: what Add camera must not hand out twice. */
export const connectedRoles = (rows) => (rows || []).filter((r) => r.state === 'connected' && r.kind === 'camera' && r.role).map((r) => r.role);

/** Rows that are only clutter: codes nobody used, and codes that ran out. Never a device that paired. */
export const unusedIds = (rows) => (rows || []).filter((r) => r.state === 'expired' || r.state === 'waiting').map((r) => r.id);

/** One line for the Settings row. `null` when the list could not be read: that is not "none". */
export function devicesSummary(rows) {
  if (!Array.isArray(rows)) return null;
  const paired = rows.filter((r) => r.state === 'connected' || r.state === 'away');
  if (!paired.length) return 'None paired';
  const on = paired.filter((r) => r.state === 'connected').length;
  if (on === paired.length) return on === 1 ? '1 connected' : `${on} connected`;
  if (on === 0) return paired.length === 1 ? '1 paired, not connected' : `${paired.length} paired, none connected`;
  return `${on} of ${paired.length} connected`;
}

/** What Remove will do, said before it is done. */
export function removeLine(row) {
  if (!row) return '';
  if (row.state === 'waiting' || row.state === 'expired') return 'Remove this code?';
  const what = row.kind === 'panel' ? 'control panel' : 'camera';
  return row.state === 'connected'
    ? `Remove this ${what}? It stops ${row.kind === 'panel' ? 'controlling' : 'sending'} straight away. You can pair it again with a new code.`
    : `Remove this ${what}? You can pair it again with a new code.`;
}

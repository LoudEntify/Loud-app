// lib/cameraNudge.js — tell a paired camera to check in now.
//
// Korey, 8 Dec 2026: "fix all the limits stated above". One of them: a
// control sent to the phone took up to four seconds, because the phone
// learns of it at its next check-in with the server.
//
// The check-in stays the way a request reaches the phone
// (lib/cameraRemote.js): one place the truth is kept, and it works when
// nothing else does. This is a tap on the shoulder so the check-in
// happens at once. The server changes one small thing about the
// camera's presence in its room (its participant note, through the
// camera service's own API), the phone hears that as an event, and
// checks in. It carries no instruction: a phone that misses it, or an
// app that does not listen for it, checks in on its own within four
// seconds, exactly as before.
//
// Never throws and never waits long: a nudge that fails is a request
// that arrives in four seconds instead of one.
import 'server-only';
import { RoomServiceClient } from 'livekit-server-sdk';

export const NUDGE_TIMEOUT_MS = 1500;

export async function nudgeCamera({ room, identity, seq = 0 } = {}) {
  const url = process.env.LIVEKIT_URL; const key = process.env.LIVEKIT_API_KEY; const secret = process.env.LIVEKIT_API_SECRET;
  if (!room || !identity || !url || !key || !secret) return { ok: false, reason: 'nothing to nudge with' };
  try {
    const sent = new RoomServiceClient(url, key, secret).updateParticipant(room, identity, JSON.stringify({ checkIn: seq, at: Date.now() }));
    const result = await Promise.race([sent.then(() => 'sent'), new Promise((r) => setTimeout(() => r('slow'), NUDGE_TIMEOUT_MS))]);
    sent.catch(() => {});
    return { ok: result === 'sent', reason: result === 'sent' ? null : 'the camera service was slow' };
  } catch (e) {
    return { ok: false, reason: String(e?.message || e).slice(0, 120) };
  }
}

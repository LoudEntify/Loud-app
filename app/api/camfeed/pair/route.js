import { limited } from '../../../../lib/apiGuard';
import { randomUUID } from 'crypto';
import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '../../../../lib/supabaseAdmin';
import { verifySession } from '../../../../lib/verifyArtistAuth';
import { mergeRemote, cleanRemote, cleanDeviceState } from '../../../../lib/cameraRemote';
import { nudgeCamera } from '../../../../lib/cameraNudge';
import { techniqueChange } from '../../../../lib/techniques';
import { cameraDecision, sourceFor } from '../../../../lib/director/decisionLog';
import { logDecision } from '../../../../lib/director/decisionStore';
import { cleanPerf } from '../../../../lib/program';
import { soundBeside } from '../../../../lib/audio/soundFacts';
import {
  CAMERA_ROLES,
  EXCLUSIVE_ROLES,
  PAIRING_TTL_MS,
  REHEARSAL_TOKEN_TTL,
  SHOW_TOKEN_TTL,
  camfeedIdentity,
  hashDeviceSecret,
  isLivePairing,
  isPresentPairing,
  mintCameraToken,
  newDeviceSecret,
  pairingCapabilities,
  pairingCode,
  rehearsalRoom,
  roomForPairing,
} from '../../../../lib/camfeedPairing';

// Camera pairing — ONE mechanism, both contexts.
//
// Kit Check and the live show used to pair cameras two different ways.
// Kit Check minted a six-character code; the live show printed three QR
// codes containing bare `/cam?room=…&slot=…&role=…` URLs with no
// credential in them at all, which meant anyone who could read the QR off
// a stream could join the show room as a camera. Both are gone. There is
// now one path — mint a pairing row, hand out a code, redeem the code —
// and the QR is simply that code rendered as a picture.
//
// ⚠️ THIS IS THE DOCUMENTED EXCEPTION TO KIT CHECK'S ZERO-LIVEKIT RULE.
// Kit Check is otherwise entirely local. Pairing a second camera and
// seeing the composed view genuinely requires moving video between two
// devices, and doing that ourselves would mean building a signalling
// path plus TURN. The exception is bounded rather than open: codes
// expire, codes are single-use, tokens carry a hard TTL, and a paired
// device gets CAMERA publish rights only.
//
// ACTIONS (all POST; the artist ones need Authorization: Bearer <token>)
//   { code }                             device redeems a code — NO AUTH,
//                                        by design: this pairs a DEVICE,
//                                        not a person.
//   { action:'start' }                   artist's own token for their
//                                        rehearsal room.
//   { action:'invite', role, slot,
//     context, show_id, room }           mint one pairing code for one
//                                        camera. Called once per camera.
//   { action:'list' }                    the artist's live rig.
//   { action:'migrate', show_id, room }  point every live pairing at the
//                                        show room. THIS IS PHASE 0b.
//   { action:'control', role, technique } the same, for a cue: the artist's
//                                        camera of that kind, and a technique
//                                        as lib/techniques.js saves it.
//   { action:'revoke', id }              pull one camera.
//   { action:'revoke', id, unused:true } withdraw a code nobody used; a
//                                        camera that paired is left alone.
//   { slot, show_id }  (no action)       legacy shape, unchanged: start +
//                                        one invite in a single response.
//
// PRE-MIGRATION: every multi-camera capability is gated on
// pairingCapabilities(). Without docs/overnight2_01_camfeed_pairings.sql
// this route behaves exactly as it did before tonight and says so in the
// response (`degraded: true`), which the UI renders as a plain sentence
// rather than an error.

const MAX_LIVE_PAIRINGS = 6;

function requireLiveKitEnv() {
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  const livekitUrl = process.env.LIVEKIT_URL;
  if (!apiKey || !apiSecret || !livekitUrl) return null;
  return { apiKey, apiSecret, livekitUrl };
}

function publicPairing(row) {
  return {
    id: row.id,
    code: row.code,
    slot: row.slot,
    role: row.role || null,
    context: row.context || 'rehearsal',
    expiresAt: row.expires_at,
    pairedAt: row.used_at || null,
    lastSeenAt: row.last_seen_at || null,
    generation: row.generation ?? 1,
    targetRoom: row.target_room || null,
    // What the controller last asked of this camera and what the phone
    // last said it is doing (lib/cameraRemote.js). Null on an app from
    // before 8 Dec 2026, which reports nothing.
    remote: cleanRemote(row.remote),
    device: cleanDeviceState(row.device_state),
    // ITEM 2 — the same predicate the cap uses, surfaced so the list and
    // the cap can agree. ADDITIVE: `list` still returns every non-revoked
    // row and nothing reading this payload today changes behaviour. It is
    // here because the cap now counts live cameras while Kit Check still
    // renders every row, so an artist can be shown six entries and still
    // be allowed to pair — and the field is what lets the UI stop showing
    // codes nobody redeemed, whenever that is picked up.
    live: isLivePairing(row),
  };
}

export async function POST(request) {
  try {
    const env = requireLiveKitEnv();
    if (!env) {
      return NextResponse.json({ error: 'Server missing LiveKit environment variables' }, { status: 500 });
    }
    const { apiKey, apiSecret, livekitUrl } = env;

    const body = await request.json().catch(() => ({}));
    const admin = getSupabaseAdmin();
    const caps = await pairingCapabilities(admin);

    // ── Device redeeming a code (no auth — the code IS the claim) ──
    if (body.code) {
      // A code is six characters and this door has no sign-in: without a
      // limit a script could guess until one opened a camera into a show.
      const stop = await limited(admin, 'camera_pair', { request });
      if (stop) return stop;
      return redeemCode({ admin, caps, body, apiKey, apiSecret, livekitUrl });
    }

    // ── Everything below is the artist's own rig ───────────────
    const auth = await verifySession(request);
    if (auth.error) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    const userId = auth.user.id;
    const action = body.action || 'legacy';

    if (action === 'start') {
      return NextResponse.json({
        ...(await artistRehearsalSession({ userId, apiKey, apiSecret, livekitUrl })),
        degraded: !caps.multiCamera,
      });
    }

    if (action === 'list') {
      if (!caps.multiCamera) return NextResponse.json({ pairings: [], degraded: true });
      const { data } = await admin
        .from('camfeed_pairings')
        .select('*')
        .eq('created_by', userId)
        .is('revoked_at', null)
        .order('created_at', { ascending: true });
      return NextResponse.json({ pairings: (data || []).map(publicPairing), degraded: false });
    }

    if (action === 'invite') {
      return createInvite({ admin, caps, body, userId });
    }

    // ── A paired camera, set from the controller ────────────────
    // (lib/cameraRemote.js). The request is stored on the pairing and
    // handed to the phone at its next check-in (/api/camfeed/session).
    // Scoped to the caller's own pairings by `created_by`: a request for
    // someone else's camera finds no row and is answered like one for a
    // camera that does not exist. A pairing that was never redeemed, or
    // has been removed, is not a camera and cannot be set.
    if (action === 'control') {
      if (!caps.multiCamera) return NextResponse.json({ error: 'Paired cameras are not switched on here.' }, { status: 409 });
      // ── BY CAMERA, FOR A CUE (14 Dec 2026) ───────────────────────
      // A cue sheet names a camera by what it is (Main, Close, Side),
      // not by a pairing, and carries a technique as the artist chose
      // it (lib/techniques.js). The device following the sheet may be a
      // phone that has never listed the pairings. So a request may name
      // `role` in place of `id`, and `technique` in place of `change`:
      // the artist's own camera of that kind that is here now is found,
      // and the technique becomes lens commands for THAT camera's zoom
      // range and where it is zoomed at this moment. Owner-scoped
      // exactly as before: only the signed-in artist's own cameras.
      const COLS = 'id, remote, used_at, revoked_at, last_seen_at, device_state, device_identity, target_room, context, slot, role, created_by';
      const byRole = !body.id && typeof body.role === 'string';
      if (!body.id && !byRole) return NextResponse.json({ error: 'Which camera?' }, { status: 400 });
      let row = null; let readError = null;
      if (byRole) {
        const role = body.role === 'main' ? 'wide' : body.role;
        if (!['wide', 'close', 'side'].includes(role)) return NextResponse.json({ error: 'Which camera?' }, { status: 400 });
        const found = await admin.from('camfeed_pairings').select(COLS).eq('created_by', userId).eq('role', role).is('revoked_at', null).not('used_at', 'is', null).order('last_seen_at', { ascending: false, nullsFirst: false }).limit(4);
        readError = found.error || null;
        row = (found.data || []).find((p) => isPresentPairing(p)) || null;
        if (!readError && !row) return NextResponse.json({ error: 'That camera is not here.', skipped: 'absent' }, { status: 404 });
      } else {
        const found = await admin.from('camfeed_pairings').select(COLS).eq('id', body.id).eq('created_by', userId).maybeSingle();
        row = found.data || null; readError = found.error || null;
      }
      if (body.technique !== undefined && !readError && row) {
        const device = cleanDeviceState(row.device_state);
        if (!device) return NextResponse.json({ error: 'That camera has not reported its lens yet.', skipped: 'unreported' }, { status: 409 });
        const made = techniqueChange(body.technique, { limits: device.limits, zoom: device.zoom ?? 1 });
        // Not an error the show should hear about: the camera is already
        // there, or its lens cannot do it. Said back, and nothing is sent.
        if (!made.change) return NextResponse.json({ ok: true, skipped: made.why || 'nothing to do' });
        body.change = made.change;
      }
      // No `remote` column yet (the migration has not been applied here):
      // say so plainly instead of pretending the change was sent.
      if (readError) return NextResponse.json({ error: 'Camera control is not available on this server yet.' }, { status: 409 });
      if (!row || row.revoked_at || !row.used_at) return NextResponse.json({ error: 'That camera is not paired.' }, { status: 404 });
      const merged = mergeRemote(row.remote, body.change);
      if (!merged.changed) return NextResponse.json({ error: 'That is not a camera setting.' }, { status: 400 });
      const { error: writeError } = await admin.from('camfeed_pairings').update({ remote: merged.remote }).eq('id', row.id).eq('created_by', userId);
      if (writeError) return NextResponse.json({ error: 'That did not reach the camera. Try again.' }, { status: 503 });
      // A tap on the shoulder, so the phone checks in now instead of in
      // up to four seconds (lib/cameraNudge.js). Best effort: the request
      // is already stored, and the phone's own check-in finds it either way.
      const nudge = await nudgeCamera({ room: roomForPairing(row), identity: row.device_identity, seq: merged.remote.seq });
      // Written down for training when it is a move or a shot size in a
      // show (lib/director/decisionLog.js): a press on the controller and
      // a cue's technique are a person's decisions. A rehearsal, and a
      // change of lens or mirror, are not directing and are left out.
      if (row.context === 'show' && row.target_room) {
        const payload = cameraDecision({ role: row.role, change: body.change, technique: body.technique || null, via: body.via === 'cue' ? 'cue' : 'controller', device: cleanDeviceState(row.device_state), audio: soundBeside(body.audio) });
        if (payload) {
          const { data: show } = await admin.from('shows').select('id, room_name, artist_id, actual_started_at, actual_ended_at, program').eq('room_name', row.target_room).eq('artist_id', userId).maybeSingle();
          // Only inside a performance (Korey, 20 Dec: the data "only fires
          // ... when the perform button is tapped"). A lens moved while the
          // artist is talking is not directing a song.
          const perf = cleanPerf(show?.program?.perf);
          if (show?.actual_started_at && !show.actual_ended_at && perf.on) {
            payload.perf = perf.n;
            payload.offset_ms = Math.max(0, Date.now() - Date.parse(show.actual_started_at));
            await logDecision(admin, { show, slot: row.slot || null, deviceId: row.device_identity, source: sourceFor(payload.by), payload });
          }
        }
      }
      return NextResponse.json({ ok: true, remote: merged.remote, nudged: nudge.ok });
    }

    if (action === 'migrate') {
      return migrateToShow({ admin, caps, body, userId });
    }

    if (action === 'revoke') {
      if (!caps.multiCamera) return NextResponse.json({ ok: true, degraded: true });
      // Scoped to the caller's own rows. A revoke of somebody else's
      // camera is not an error the caller gets to distinguish from a
      // no-op — it simply matches nothing.
      // `unused: true` withdraws a CODE and never a camera: the Add
      // camera panel sends it when the person chooses a different
      // camera, and a phone may have used the old code a moment before.
      let pull = admin
        .from('camfeed_pairings')
        .update({ revoked_at: new Date().toISOString() })
        .eq('id', body.id)
        .eq('created_by', userId);
      if (body.unused === true) pull = pull.is('used_at', null);
      await pull;
      return NextResponse.json({ ok: true });
    }

    // ── Legacy shape: one call, one code, artist token included ────
    // Kept working verbatim so nothing that already calls this breaks.
    const invite = await createInvite({
      admin,
      caps,
      body: { role: body.role || 'wide', slot: body.slot, show_id: body.show_id, context: 'rehearsal' },
      userId,
      raw: true,
    });
    if (invite.error) return NextResponse.json({ error: invite.error }, { status: invite.status || 500 });

    const session = await artistRehearsalSession({ userId, apiKey, apiSecret, livekitUrl });
    return NextResponse.json({
      ...session,
      code: invite.pairing.code,
      expiresAt: invite.pairing.expires_at,
      slot: invite.pairing.slot,
      pairingId: invite.pairing.id,
      degraded: !caps.multiCamera,
    });
  } catch (err) {
    console.error('[camfeed/pair] request failed:', err);
    return NextResponse.json({ error: 'Request failed' }, { status: 500 });
  }
}

// ─── the artist's own seat in their rehearsal room ─────────────
// Publishes their camera so the composed view is a real composition
// rather than the paired phones on their own.
async function artistRehearsalSession({ userId, apiKey, apiSecret, livekitUrl }) {
  const room = rehearsalRoom(userId);
  const identity = `contestant-a-rehearsal-${randomUUID().slice(0, 8)}`;
  const at = await mintCameraToken({
    apiKey,
    apiSecret,
    room,
    identity,
    ttl: REHEARSAL_TOKEN_TTL,
    canSubscribe: true,
  });
  return {
    token: at,
    url: livekitUrl,
    room,
    identity,
    // Surfaced so the UI can show a countdown rather than silently
    // dropping the artist out of the room.
    sessionSeconds: 20 * 60,
  };
}

// ─── mint one pairing code for one camera ──────────────────────
async function createInvite({ admin, caps, body, userId, raw = false }) {
  const slot = String(body.slot || 'a').toLowerCase();
  const role = CAMERA_ROLES.includes(body.role) ? body.role : 'wide';
  const context = body.context === 'show' ? 'show' : 'rehearsal';
  const expiresAt = new Date(Date.now() + PAIRING_TTL_MS).toISOString();

  if (caps.multiCamera) {
    // A rig, not a farm. Six is more cameras than any artist in this
    // pilot will prop, and it stops a stuck loop minting codes forever.
    //
    // ITEM 2 — the cap counts CAMERAS, not rows. This previously ran as
    // a `head: true` count of every non-revoked row, with no filter on
    // used_at or expires_at and nothing anywhere pruning: every code ever
    // minted counted against the cap forever. An artist who had rehearsed
    // a handful of times was locked out of pairing a camera, and the
    // error told them to remove one of six cameras that did not exist.
    //
    // Counted in JS rather than as an .or() chain in PostgREST, which is
    // why this fetches rows instead of a count. The result set is bounded
    // by how many codes one artist has ever minted — a few dozen at
    // worst — and isLivePairing is one readable definition of "live"
    // instead of a filter expression split across a query string.
    // ── ONE UNUSED CODE PER CAMERA ──────────────────────────────
    // A new code for a camera replaces any code this artist made for
    // that same camera and nobody used. Every opening of Add camera
    // makes a code, so without this the unused ones pile up. The newest
    // is the one on their screen; an older one for the same camera is a
    // QR nobody is looking at any more. Codes for OTHER cameras are left
    // alone: the website can show a code for each camera at once, and
    // an artist may walk round the phones scanning them in turn.
    await admin
      .from('camfeed_pairings')
      .update({ revoked_at: new Date().toISOString() })
      .eq('created_by', userId)
      .eq('role', role)
      .eq('slot', slot)
      .is('used_at', null)
      .is('revoked_at', null);

    const { data: existing } = await admin
      .from('camfeed_pairings')
      .select('id, role, used_at, expires_at, last_seen_at, revoked_at')
      .eq('created_by', userId)
      .is('revoked_at', null);
    // Cameras that are THERE (lib/pairingLiveness.js isPresentPairing):
    // the same thing kit check shows, so the artist is never told to
    // remove a camera they cannot see.
    const liveCount = (existing || []).filter((p) => isPresentPairing(p)).length;
    if (liveCount >= MAX_LIVE_PAIRINGS) {
      const err = { error: `You already have ${MAX_LIVE_PAIRINGS} cameras paired. Remove one first.`, status: 409 };
      return raw ? err : NextResponse.json({ error: err.error }, { status: err.status });
    }

    // ── ONE MAIN, ONE CONTROL PANEL ─────────────────────────────
    // Korey's rig on 5 Nov held two devices both called Main: his own
    // phone and a second one paired into the same role. Both claimed
    // the same cut, the Kit Check tiles both read "Main · on air
    // first", and which one a viewer saw was whichever the fallback
    // chain reached first. Two pictures claiming one cut is not a
    // second angle, it is a coin toss.
    //
    // Refused at minting rather than at redemption, because a code
    // already in somebody's hand is the wrong place to discover it.
    if (EXCLUSIVE_ROLES.includes(role)) {
      const held = (existing || []).find((p) => p.role === role && isPresentPairing(p));
      if (held) {
        const what = role === 'director' ? 'a control panel' : 'a main camera';
        const err = { error: `You already have ${what}. Remove it first, or pair this one as another angle.`, status: 409 };
        return raw ? err : NextResponse.json({ error: err.error }, { status: err.status });
      }
    }
  }

  // show_id is OMITTED rather than sent as null when there is no
  // upcoming show. A rehearsal is not tied to a show — an artist should
  // be able to pair a camera before scheduling anything — and omitting
  // lets a column default apply if one is ever added.
  const base = { slot, code: pairingCode(), created_by: userId, expires_at: expiresAt };
  if (body.show_id) base.show_id = body.show_id;

  const row = caps.multiCamera
    ? { ...base, role, context, target_room: body.room || null, generation: 1 }
    : base;

  const { data, error } = await admin.from('camfeed_pairings').insert(row).select().single();
  if (error) {
    console.error('[camfeed/pair] insert failed:', error);
    // The real Postgres message goes back to the caller. A generic
    // "Could not create a pairing code" is what cost a previous test
    // sitting: the actual cause was a NOT NULL on show_id, which the
    // message would have named immediately. Nothing here is sensitive —
    // it is the caller's own failed write.
    const message = /relation .* does not exist|schema cache/i.test(error.message || '')
      ? 'Camera pairing needs docs/show_access_migration.sql to be run first.'
      : `Could not create a pairing code — ${error.message}`;
    const err = { error: message, status: 500 };
    return raw ? err : NextResponse.json({ error: message }, { status: 500 });
  }

  if (raw) return { pairing: data };
  return NextResponse.json({ pairing: publicPairing(data), degraded: !caps.multiCamera });
}

// ─── PHASE 0b: the handover ────────────────────────────────────
// Kit Check calls this at countdown-zero, immediately before pushing the
// artist to /live. It rewrites `target_room` on every one of this
// artist's live pairings and bumps `generation`. Each paired phone is
// polling /api/camfeed/session; within one poll interval it sees a
// generation it hasn't seen, tears down its connection to the rehearsal
// room and reconnects to the show room with the token this write made
// available. Nobody touches a phone.
//
// Why an artist-initiated UPDATE and not something automatic: the show
// room's name is only knowable once a specific show is resolved, and the
// artist's own client is the one thing that definitely knows which show
// it is walking into. A server-side scheduler would have to guess, and
// guessing wrong puts a camera in somebody else's broadcast.
async function migrateToShow({ admin, caps, body, userId }) {
  if (!caps.multiCamera) {
    // Honest, not silent. The Kit Check UI turns this into a sentence
    // telling the artist their paired phones will need re-pairing once
    // they are live — which is the truth of the pre-migration state.
    return NextResponse.json({ migrated: 0, degraded: true });
  }

  let room = body.room || null;
  if (!room && body.show_id) {
    const { data: show } = await admin
      .from('shows')
      .select('id, room_name, artist_id')
      .eq('id', body.show_id)
      .maybeSingle();
    // Ownership is checked HERE, not on the client. Migrating cameras
    // into a room means publishing into a broadcast; the only person who
    // may do that is the artist whose show it is.
    if (!show) return NextResponse.json({ error: 'That show could not be found.' }, { status: 404 });
    if (show.artist_id && show.artist_id !== userId) {
      return NextResponse.json({ error: 'That show belongs to another artist.' }, { status: 403 });
    }
    room = show.room_name;
  }
  if (!room) {
    return NextResponse.json({ error: 'A show id or room name is required.' }, { status: 400 });
  }

  const { data: live } = await admin
    .from('camfeed_pairings')
    .select('*')
    .eq('created_by', userId)
    .is('revoked_at', null);

  const targets = (live || []).filter((p) => p.target_room !== room);
  // Row-by-row rather than one bulk UPDATE because `generation + 1` needs
  // each row's own current value, and PostgREST has no expression-update.
  // At most MAX_LIVE_PAIRINGS rows — the loop is bounded and tiny.
  for (const p of targets) {
    await admin
      .from('camfeed_pairings')
      .update({
        target_room: room,
        generation: (p.generation ?? 1) + 1,
        context: 'show',
        // The pairing code is long dead by now (single-use), but push the
        // window out anyway so a phone that reconnects late in a long
        // show is never refused for an expiry that stopped meaning
        // anything the moment it was redeemed. ONLY for a code that was
        // redeemed: pushing it out for one nobody used brought a dead
        // code back to life for six hours (1 December).
        ...(p.used_at ? { expires_at: new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString() } : {}),
        ...(body.show_id ? { show_id: body.show_id } : {}),
      })
      .eq('id', p.id)
      .eq('created_by', userId);
  }

  return NextResponse.json({ migrated: targets.length, room, degraded: false });
}

// ─── device redeems a code ─────────────────────────────────────
async function redeemCode({ admin, caps, body, apiKey, apiSecret, livekitUrl }) {
  const code = String(body.code).trim().toUpperCase();
  const { data: pairing } = await admin
    .from('camfeed_pairings')
    .select('*')
    .eq('code', code)
    .maybeSingle();

  if (!pairing) {
    return NextResponse.json({ error: 'That pairing code is not valid.' }, { status: 404 });
  }
  if (pairing.used_at) {
    return NextResponse.json({ error: 'That pairing code has already been used.' }, { status: 409 });
  }
  if (new Date(pairing.expires_at).getTime() < Date.now()) {
    return NextResponse.json({ error: 'That pairing code has expired. Generate a new one.' }, { status: 410 });
  }
  if (caps.multiCamera && pairing.revoked_at) {
    return NextResponse.json({ error: 'That camera was removed. Ask for a new code.' }, { status: 410 });
  }

  const room = roomForPairing(pairing);
  const identity = camfeedIdentity({ slot: pairing.slot, role: pairing.role });
  const isShow = (pairing.context || 'rehearsal') === 'show';

  // Mark used FIRST. If token minting fails after this the artist mints a
  // new code, which is a small annoyance; the reverse ordering would let
  // a code that already produced a working token be redeemed twice.
  const redeemPatch = { used_at: new Date().toISOString() };
  let deviceSecret = null;
  if (caps.multiCamera) {
    deviceSecret = newDeviceSecret();
    redeemPatch.device_secret_hash = hashDeviceSecret(deviceSecret);
    redeemPatch.device_identity = identity;
    redeemPatch.last_seen_at = new Date().toISOString();
  }
  await admin.from('camfeed_pairings').update(redeemPatch).eq('id', pairing.id);

  const token = await mintCameraToken({
    apiKey,
    apiSecret,
    room,
    identity,
    ttl: isShow ? SHOW_TOKEN_TTL : REHEARSAL_TOKEN_TTL,
    canSubscribe: isShow,
  });

  return NextResponse.json({
    token,
    url: livekitUrl,
    room,
    slot: pairing.slot,
    role: pairing.role || null,
    context: pairing.context || 'rehearsal',
    // The two values the phone needs to keep following this pairing.
    // Absent pre-migration, which is exactly how the phone knows not to
    // bother polling.
    pairingId: caps.multiCamera ? pairing.id : null,
    deviceSecret,
    generation: pairing.generation ?? 1,
  });
}

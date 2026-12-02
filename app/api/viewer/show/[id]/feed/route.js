// GET /api/viewer/show/:id/feed — where a viewer watches this show.
//
// Korey, 2 Dec: "the viewer should only receive the final product, not
// all 3 cameras at once." The final product is one stream in the show's
// audience room (lib/player/feedRules.js). This answers, for one viewer:
// is it there, and if so the way in to it; if not, the way in to the
// show's own room, where the viewer's player takes the one camera on
// air (never all of them) so the show is still watched.
//
//   ?identity=  the viewer's name in the room (lib/player/liveRoomRules.js viewerIdentity)
//   ?want=direct  the player found the final product missing or stuck and asks for the other way in
//   ?check=1    only "which is it now?": no way in is made, and the answer may be shared between viewers
//
// Open, like /api/token: people watch without an account. The way in it
// hands out can watch and can do nothing else: it cannot send picture,
// sound or data. Rate-limited.
import { NextResponse } from 'next/server';
import { AccessToken, RoomServiceClient } from 'livekit-server-sdk';
import { getSupabaseAdmin } from '../../../../../../lib/supabaseAdmin';
import { rateLimit, clientKey } from '../../../../../../lib/rateLimit';
import { correlationFrom, withCorrelation } from '../../../../../../lib/correlation';
import { PUBLIC_SHOW_CACHE, PRIVATE_NO_STORE } from '../../../../../../lib/cachePolicy';
import { toHttpUrl } from '../../../../../../lib/pipeline/livekitEgress';
import { audienceRoomOf, feedModeFor, cleanViewerName } from '../../../../../../lib/player/feedRules';

// Who was last found in an audience room, kept for a moment so a full
// house joining at once asks LiveKit once and not once each.
const seen = new Map(); // audience room -> { at, mode }
const SEEN_FOR_MS = 2500;

async function modeOf(room, env) {
  const audience = audienceRoomOf(room);
  const had = seen.get(audience);
  if (had && Date.now() - had.at < SEEN_FOR_MS) return had.mode;
  let mode = 'direct';
  try {
    const svc = new RoomServiceClient(toHttpUrl(env.LIVEKIT_URL), env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET);
    mode = feedModeFor(await svc.listParticipants(audience));
  } catch { mode = 'direct'; } // a room nobody is in does not exist yet
  seen.set(audience, { at: Date.now(), mode });
  if (seen.size > 500) for (const [k, v] of seen) if (Date.now() - v.at > SEEN_FOR_MS) seen.delete(k);
  return mode;
}

export async function GET(request, { params }) {
  const cid = correlationFrom(request);
  const gate = rateLimit(clientKey(request, 'viewer-feed'), { limit: 120, windowMs: 60000 });
  if (!gate.ok) return withCorrelation(NextResponse.json({ error: 'Rate limited' }, { status: 429 }), cid);
  const env = process.env;
  if (!env.LIVEKIT_API_KEY || !env.LIVEKIT_API_SECRET || !env.LIVEKIT_URL) {
    return withCorrelation(NextResponse.json({ error: 'Watching live is not set up on this server.' }, { status: 503 }), cid);
  }
  const { searchParams } = new URL(request.url);
  const admin = getSupabaseAdmin();
  const { data: show, error } = await admin.from('shows').select('id, room_name').eq('id', params.id).maybeSingle();
  if (error) return withCorrelation(NextResponse.json({ error: 'Could not load this show.' }, { status: 503 }), cid);
  if (!show?.room_name) return withCorrelation(NextResponse.json({ error: 'No such show.' }, { status: 404 }), cid);

  const mode = searchParams.get('want') === 'direct' ? 'direct' : await modeOf(show.room_name, env);

  if (searchParams.get('check') === '1') {
    const res = NextResponse.json({ mode });
    res.headers.set('Cache-Control', PUBLIC_SHOW_CACHE);
    return withCorrelation(res, cid);
  }

  const room = mode === 'program' ? audienceRoomOf(show.room_name) : show.room_name;
  const at = new AccessToken(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET, { identity: cleanViewerName(searchParams.get('identity')) });
  // Watch only. Comments, reactions and support go through the API, so
  // a viewer has nothing to send into a room.
  at.addGrant({ room, roomJoin: true, canPublish: false, canSubscribe: true, canPublishData: false });
  const res = NextResponse.json({ mode, room, url: env.LIVEKIT_URL, token: await at.toJwt() });
  res.headers.set('Cache-Control', PRIVATE_NO_STORE);
  return withCorrelation(res, cid);
}

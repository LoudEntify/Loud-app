// POST /api/artist/shows/:id/go-live — the countdown reached zero (or the
// artist is in Kit Check at the slot): start the egress and the broadcast.
// Only inside the window (slot − 30 min to close): no unscheduled go-live.
import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '../../../../../../lib/supabaseAdmin';
import { verifyArtistAuth } from '../../../../../../lib/verifyArtistAuth';
import { correlationFrom, withCorrelation } from '../../../../../../lib/correlation';
import { loadOwnedShow } from '../../../../../../lib/artistShow';
import { goLive } from '../../../../../../lib/pipeline/lifecycle';
import { cameraRecordingsOn, dueForCameraCheck, keepCameraRecordings, within, CAMERA_RECORDINGS_TIMEOUT_MS } from '../../../../../../lib/pipeline/cameraRecordings';
import { ensureSession } from '../../../../../../lib/director/decisionStore';
import { supabaseLifecycleStore, egressFor } from '../../../../../../lib/pipeline/store';
import { windowOpensAt, windowClosesAt } from '../../../../../../lib/showWindow';

export async function POST(request, { params }) {
  const cid = correlationFrom(request);
  const auth = await verifyArtistAuth(request);
  if (auth.error) return withCorrelation(NextResponse.json({ error: auth.error }, { status: auth.status }), cid);
  const admin = getSupabaseAdmin();
  const owned = await loadOwnedShow(admin, params.id, auth.user.id);
  if (owned.error) return withCorrelation(NextResponse.json({ error: owned.error }, { status: owned.status }), cid);
  const { show } = owned;
  if (show.actual_ended_at || show.cancelled_at) return withCorrelation(NextResponse.json({ error: 'This show has ended.' }, { status: 409 }), cid);
  if (show.actual_started_at) return withCorrelation(NextResponse.json({ ok: true, already: true }), cid);
  const now = Date.now();
  const force = process.env.LOUDENTIFY_LOCAL_STACK === '1' && request.headers.get('x-loudentify-test') === 'force-live';
  // The refusal used to state the rule and nothing else, so an artist
  // refused at 20:45 for a 20:40 show — comfortably inside the window —
  // had no way to tell whether the clock, the booking or the rule was
  // wrong, and neither did we. It now says the window it compared
  // against. All three times come from the row and the server clock, so
  // a mismatch between them is the answer.
  const opens = windowOpensAt(show);
  const closes = windowClosesAt(show);
  if (!force && (now < opens || now > closes)) {
    const at = (ms) => new Date(ms).toISOString().slice(11, 16);
    return withCorrelation(NextResponse.json({
      error: `Your show can only start inside its booked window. This one runs ${at(opens)}–${at(closes)} UTC and it is ${at(now)} UTC now.`,
      window: { opensAt: new Date(opens).toISOString(), closesAt: new Date(closes).toISOString(), serverNow: new Date(now).toISOString(), slatedAt: show.slated_at },
    }, { status: 409 }), cid);
  }
  const { data: consent } = await admin.from('consent_records').select('granted').eq('user_id', show.artist_id).eq('consent_type', 'training_data').order('recorded_at', { ascending: false }).limit(1);
  const trainingAllowed = consent?.[0] ? Boolean(consent[0].granted) : true;
  // Anything thrown past here used to leave the runtime to answer, which
  // it does with a 500 and no body — and the console then has nothing to
  // show but "We could not start the broadcast." An artist standing in
  // front of an audience needs a sentence with something to do in it, and
  // the correlation id to find the rest.
  try {
    const r = await goLive(supabaseLifecycleStore(admin), egressFor(show.id), { showId: show.id, correlationId: cid, trainingAllowed });
    // Each camera's own picture, from the first second, where that is
    // switched on (lib/pipeline/cameraRecordings.js). Bounded, and never
    // a reason a show does not start; the heartbeat asks again.
    if (!r?.error && cameraRecordingsOn().on && dueForCameraCheck(show.id)) {
      const { data: liveShow } = await admin.from('shows').select('id, room_name, artist_id, actual_started_at, actual_ended_at').eq('id', show.id).maybeSingle();
      if (liveShow) await within(CAMERA_RECORDINGS_TIMEOUT_MS, keepCameraRecordings(admin, { show: liveShow, trainingAllowed, ensureSession }));
    }
    return withCorrelation(NextResponse.json(r), cid);
  } catch (e) {
    console.error('[go-live]', cid, e);
    return withCorrelation(NextResponse.json({ error: `Your show could not be started. Nothing is lost: try Go live again. If it keeps failing, end the show and rebook. (ref ${cid})` }, { status: 500 }), cid);
  }
}

// /api/artist/shows/:id/decisions — the cuts of a show, and the artist's
// verdict on each (lib/director/feedback.js).
//
//   GET   the cuts of this show, oldest first, each with the artist's
//         newest verdict: { cuts: [...], line }
//   POST  { verdict: 'good' | 'bad', reason?, decision_id | cut_seq }
//         one verdict on one cut. A cut is named by its decision id, or
//         by its number in the show for the cut that is on air now.
//
// Auth: verifyArtistAuth (bearer → artist) + loadOwnedShow, as the
// programme route. The tables behind it (`director_decisions`,
// `director_feedback`) are closed to every browser key; this route reads
// and writes them with the service role, only for the caller's own show,
// and a verdict is only ever written against a decision of that show.
import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '../../../../../../lib/supabaseAdmin';
import { verifyArtistAuth } from '../../../../../../lib/verifyArtistAuth';
import { correlationFrom, withCorrelation } from '../../../../../../lib/correlation';
import { loadOwnedShow } from '../../../../../../lib/artistShow';
import { cleanFeedback, cutsForReview, reviewLine } from '../../../../../../lib/director/feedback';

export const dynamic = 'force-dynamic';

async function owned(request, params) {
  const cid = correlationFrom(request);
  const admin = getSupabaseAdmin();
  if (!admin) return { cid, error: 'The server is not set up for this.', status: 500 };
  const auth = await verifyArtistAuth(request);
  if (auth.error) return { cid, error: auth.error, status: auth.status };
  const o = await loadOwnedShow(admin, params.id, auth.user.id);
  if (o.error) return { cid, error: o.error, status: o.status };
  return { cid, admin, auth, show: o.show, slot: o.slot };
}
const json = (body, status, cid) => withCorrelation(NextResponse.json(body, { status }), cid);

// `payload->cut->>to` is not null: the row is a cut. (A change of look or
// of mode has `cut: null` in its payload, which is JSON null and not SQL
// null, so `payload->cut is not null` would let it through.)
// A show's cuts are counted in hundreds (about 70 in half an hour), so one read holds them.
const MAX_CUTS = 2000;

export async function GET(request, { params }) {
  const c = await owned(request, params);
  if (c.error) return json({ error: c.error }, c.status, c.cid);
  const { admin, auth, show, cid } = c;
  const { data: decisions, error } = await admin.from('director_decisions')
    .select('decision_id, decided_at, payload')
    .eq('session_id', show.id).eq('payload->>type', 'programme').not('payload->cut->>to', 'is', null)
    .order('decided_at', { ascending: true }).limit(MAX_CUTS);
  if (error) return json({ error: 'We could not read the cuts of this show.' }, 500, cid);
  const ids = (decisions || []).map((d) => d.decision_id);
  let feedback = [];
  if (ids.length) {
    const got = await admin.from('director_feedback').select('decision_id, verdict, reason_code, given_at').eq('session_id', show.id).eq('artist_id', auth.user.id).order('given_at', { ascending: true }).limit(MAX_CUTS * 4);
    feedback = got.data || [];
  }
  const cuts = cutsForReview(decisions || [], feedback);
  return json({ cuts, line: reviewLine(cuts) }, 200, cid);
}

export async function POST(request, { params }) {
  const c = await owned(request, params);
  if (c.error) return json({ error: c.error }, c.status, c.cid);
  const { admin, auth, show, cid } = c;
  let body; try { body = await request.json(); } catch { body = null; }
  const fb = cleanFeedback(body);
  if (!fb) return json({ error: 'Say which cut, and whether it was good or bad.' }, 400, cid);
  // The decision must be a cut of THIS show. By id, or the newest cut with that number.
  let find = admin.from('director_decisions').select('decision_id, payload').eq('session_id', show.id).eq('payload->>type', 'programme').not('payload->cut->>to', 'is', null);
  find = fb.decisionId ? find.eq('decision_id', fb.decisionId) : find.eq('payload->>cut_seq', String(fb.cutSeq)).order('decided_at', { ascending: false });
  const { data: found, error: findError } = await find.limit(1);
  if (findError) return json({ error: 'We could not find that cut.' }, 500, cid);
  const decision = found?.[0];
  if (!decision || decision.payload?.cut == null) return json({ error: 'That cut is not one of this show\'s.' }, 404, cid);
  const { error } = await admin.from('director_feedback').insert({ session_id: show.id, decision_id: decision.decision_id, artist_id: auth.user.id, verdict: fb.verdict, reason_code: fb.reason });
  if (error) return json({ error: 'That did not save. Try again.' }, 500, cid);
  return json({ ok: true, decision_id: decision.decision_id, verdict: fb.verdict, reason: fb.reason }, 200, cid);
}

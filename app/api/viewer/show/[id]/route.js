// GET /api/viewer/show/:id — the public show payload for the show screen.
// Open and rate-limited; a signed-in caller also gets their own vote.
import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '../../../../../lib/supabaseAdmin';
import { rateLimit, clientKey } from '../../../../../lib/rateLimit';
import { correlationFrom, withCorrelation } from '../../../../../lib/correlation';
import { optionalSession } from '../../../../../lib/viewerAuth';
import { loadShowForViewer, viewerCount, openPrompt } from '../../../../../lib/showPayload';
import { PUBLIC_SHOW_CACHE, PRIVATE_NO_STORE, isAnonymous } from '../../../../../lib/cachePolicy';

export async function GET(request, { params }) {
  const cid = correlationFrom(request);
  const gate = rateLimit(clientKey(request, 'viewer-show'), { limit: 240, windowMs: 60000 });
  if (!gate.ok) return withCorrelation(NextResponse.json({ error: 'Rate limited' }, { status: 429 }), cid);
  const admin = getSupabaseAdmin();
  const { show, error } = await loadShowForViewer(admin, params.id);
  if (error) return withCorrelation(NextResponse.json({ error: 'Could not load this show.' }, { status: 503 }), cid);
  // Decided once, from the request and nothing else: an answer may be
  // shared between viewers only if the request that produced it said
  // nothing about who was asking (lib/cachePolicy.js).
  const cache = isAnonymous(request) ? PUBLIC_SHOW_CACHE : PRIVATE_NO_STORE;
  if (!show) {
    // "No such show" is also the same for everyone, and a screen left
    // open on a dead link polls it for ever.
    const gone = NextResponse.json({ error: 'No such show.' }, { status: 404 });
    gone.headers.set('Cache-Control', cache);
    return withCorrelation(gone, cid);
  }
  const [count, prompt, session] = await Promise.all([viewerCount(admin, show.id), openPrompt(admin, show), optionalSession(request)]);
  let myVote = null;
  if (prompt && session.user) {
    const { data } = await admin.from('prompt_responses').select('choice_index, text_body').eq('prompt_id', prompt.id).eq('user_id', session.user.id).maybeSingle();
    myVote = data || null;
  }
  let following = false;
  let reminded = false;
  if (session.user) {
    const [{ data: f }, { data: r }] = await Promise.all([
      admin.from('follows').select('artist_id').eq('follower_id', session.user.id).eq('artist_id', show.artist_id).maybeSingle(),
      admin.from('show_reminders').select('show_id').eq('user_id', session.user.id).eq('show_id', show.id).maybeSingle(),
    ]);
    following = Boolean(f); reminded = Boolean(r);
  }
  const { data: nextShow } = await admin.from('shows').select('id, title, slated_at').eq('artist_id', show.artist_id).gt('slated_at', new Date().toISOString()).is('cancelled_at', null).neq('id', show.id).order('slated_at').limit(1).maybeSingle();
  // The recording, once the show has ended and the artist has made it
  // public (23 Dec): the end card offers it, so "the show has ended" is
  // not the end of the road for someone who arrives late. Only a public
  // one is ever named here, and only by its id: playing it goes through
  // /api/recordings/:id/url, which checks again.
  let replay = null;
  if (show.derived_state === 'ended') {
    const { data: recs } = await admin.from('recordings').select('id, duration_ms, verified_at').eq('show_id', show.id).eq('visibility', 'public').not('verified_at', 'is', null).order('duration_ms', { ascending: false, nullsFirst: false }).limit(1);
    if (recs?.[0]) replay = { id: recs[0].id, duration_ms: recs[0].duration_ms ?? null };
  }
  const res = NextResponse.json({ show, viewers: count, prompt, myVote, following, reminded, nextShow: nextShow || null, replay, serverNow: new Date().toISOString() });
  // Without a sign-in, myVote, following and reminded above are null,
  // false and false for everyone: nothing in this answer is about one
  // person, so the CDN may hand it to every viewer of the show for two
  // seconds. With a sign-in it is personal and is never stored.
  res.headers.set('Cache-Control', cache);
  return withCorrelation(res, cid);
}

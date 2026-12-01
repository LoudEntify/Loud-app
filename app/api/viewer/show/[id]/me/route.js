// app/api/viewer/show/[id]/me/route.js
// ─────────────────────────────────────────────────────────────
// What is true of THIS viewer on this show: their vote on the open
// prompt, whether they follow the artist, whether they asked to be
// reminded.
//
// It is a route of its own so that everything else about a show can be
// the same for every viewer and be stored at the edge of the network
// (lib/cachePolicy.js). These three facts used to ride on the show
// payload, which made the whole payload personal, which meant every
// viewer's five-second poll went to the database: up to seven reads,
// twenty thousand times a second at a hundred thousand viewers.
//
// A viewer asks this ONCE, when they open the show. After that their
// own screen already knows: a vote, a follow or a reminder is something
// they just did on it.
//
// Signed-in only, never stored, and it returns nothing about anyone but
// the caller.
//
// PRD rows 90, 96. S&I: Database, Stateless hosting.
// ─────────────────────────────────────────────────────────────
import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '../../../../../../lib/supabaseAdmin';
import { rateLimit } from '../../../../../../lib/rateLimit';
import { correlationFrom, withCorrelation } from '../../../../../../lib/correlation';
import { requireSession } from '../../../../../../lib/viewerAuth';
import { openPrompt } from '../../../../../../lib/showPayload';
import { PRIVATE_NO_STORE } from '../../../../../../lib/cachePolicy';

export async function GET(request, { params }) {
  const cid = correlationFrom(request);
  const reply = (body, init) => {
    const res = NextResponse.json(body, init);
    res.headers.set('Cache-Control', PRIVATE_NO_STORE);
    return withCorrelation(res, cid);
  };

  const session = await requireSession(request);
  if (session.error) return reply({ error: session.error }, { status: session.status });

  // Per person, not per address: a venue's whole audience can share one.
  const gate = rateLimit(`viewer-show-me:${session.user.id}`, { limit: 30, windowMs: 60000 });
  if (!gate.ok) return reply({ error: 'Rate limited' }, { status: 429 });

  const admin = getSupabaseAdmin();
  const { data: show, error } = await admin.from('shows').select('id, artist_id').eq('id', params.id).maybeSingle();
  if (error) return reply({ error: 'Could not load this show.' }, { status: 503 });
  if (!show) return reply({ error: 'No such show.' }, { status: 404 });

  const userId = session.user.id;
  const prompt = await openPrompt(admin, show);
  const [vote, follow, reminder] = await Promise.all([
    prompt
      ? admin.from('prompt_responses').select('choice_index, text_body').eq('prompt_id', prompt.id).eq('user_id', userId).maybeSingle()
      : Promise.resolve({ data: null }),
    admin.from('follows').select('artist_id').eq('follower_id', userId).eq('artist_id', show.artist_id).maybeSingle(),
    admin.from('show_reminders').select('show_id').eq('user_id', userId).eq('show_id', show.id).maybeSingle(),
  ]);

  return reply({
    myVote: vote.data || null,
    // Which prompt the vote is for, so a screen that has moved on to a
    // newer prompt does not show an old answer against it.
    promptId: prompt?.id || null,
    following: Boolean(follow.data),
    reminded: Boolean(reminder.data),
  });
}

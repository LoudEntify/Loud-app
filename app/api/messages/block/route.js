import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '../../../../lib/supabaseAdmin';
import { verifySession } from '../../../../lib/verifyArtistAuth';
import { UUID } from '../../../../lib/messages';

// POST { userId, blocked } — block or unblock somebody. Signed in; only the
// caller's own blocks are ever written.
export async function POST(request) {
  const auth = await verifySession(request);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { userId, blocked } = (await request.json().catch(() => null)) || {};
  if (!UUID.test(String(userId || '')) || userId === auth.user.id) return NextResponse.json({ error: 'No such person.' }, { status: 400 });
  const admin = getSupabaseAdmin();
  const { error } = blocked
    ? await admin.from('message_blocks').upsert({ blocker_id: auth.user.id, blocked_id: userId })
    : await admin.from('message_blocks').delete().eq('blocker_id', auth.user.id).eq('blocked_id', userId);
  if (error) return NextResponse.json({ error: 'That did not save. Try again.' }, { status: 500 });
  return NextResponse.json({ blocked: Boolean(blocked) });
}

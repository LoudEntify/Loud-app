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

// GET — the accounts the caller has blocked, with their names.
export async function GET(request) {
  const auth = await verifySession(request);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const admin = getSupabaseAdmin();
  const { data: rows, error } = await admin.from('message_blocks').select('blocked_id').eq('blocker_id', auth.user.id).order('created_at', { ascending: false }).limit(50);
  if (error) return NextResponse.json({ error: 'That could not be read.' }, { status: 500 });
  const ids = (rows || []).map((r) => r.blocked_id);
  const { data: people } = ids.length ? await admin.from('profiles').select('id, display_name, username').in('id', ids) : { data: [] };
  return NextResponse.json({ blocked: ids.map((id) => { const p = (people || []).find((x) => x.id === id); return { id, name: p?.display_name || p?.username || 'An account' }; }) });
}

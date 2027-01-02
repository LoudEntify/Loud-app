import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '../../../lib/supabaseAdmin';
import { verifySession } from '../../../lib/verifyArtistAuth';

const TOKEN = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,80}\]$/;

async function read(request) {
  const auth = await verifySession(request);
  if (auth.error) return { stop: NextResponse.json({ error: auth.error }, { status: auth.status }) };
  const body = (await request.json().catch(() => null)) || {};
  if (!TOKEN.test(String(body.token || ''))) return { stop: NextResponse.json({ error: 'Not a push address.' }, { status: 400 }) };
  return { me: auth.user.id, body };
}

// PUT { token, platform } — this phone is told about the caller's messages.
// A token belongs to one account at a time: the last one to sign in on it.
export async function PUT(request) {
  const { stop, me, body } = await read(request);
  if (stop) return stop;
  const admin = getSupabaseAdmin();
  const { error } = await admin.from('push_tokens').upsert({ token: body.token, user_id: me, platform: body.platform === 'ios' ? 'ios' : 'android', updated_at: new Date().toISOString() });
  if (error) return NextResponse.json({ error: 'That did not save.' }, { status: 500 });
  return NextResponse.json({ ok: true });
}

// DELETE { token } — signing out: stop telling this phone.
export async function DELETE(request) {
  const { stop, me, body } = await read(request);
  if (stop) return stop;
  await getSupabaseAdmin().from('push_tokens').delete().eq('token', body.token).eq('user_id', me);
  return NextResponse.json({ ok: true });
}

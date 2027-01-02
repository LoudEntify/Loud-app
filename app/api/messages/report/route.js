import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '../../../../lib/supabaseAdmin';
import { verifySession } from '../../../../lib/verifyArtistAuth';
import { limited } from '../../../../lib/apiGuard';
import { UUID } from '../../../../lib/messages';

// POST { messageId } — report a message that was sent to the caller.
export async function POST(request) {
  const auth = await verifySession(request);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { messageId } = (await request.json().catch(() => null)) || {};
  if (!UUID.test(String(messageId || ''))) return NextResponse.json({ error: 'No such message.' }, { status: 400 });
  const admin = getSupabaseAdmin();
  const stop = await limited(admin, 'message_report', { userId: auth.user.id });
  if (stop) return stop;
  const { data: m } = await admin.from('messages').select('id, sender_id, recipient_id, body').eq('id', messageId).maybeSingle();
  if (!m || m.recipient_id !== auth.user.id) return NextResponse.json({ error: 'No such message.' }, { status: 404 });
  const { error } = await admin.from('message_reports').insert({ reporter_id: auth.user.id, reported_id: m.sender_id, message_id: m.id, body: m.body });
  if (error) return NextResponse.json({ error: 'That did not send. Try again.' }, { status: 500 });
  return NextResponse.json({ reported: true });
}

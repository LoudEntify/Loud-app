import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '../../../lib/supabaseAdmin';
import { verifySession } from '../../../lib/verifyArtistAuth';
import { limited } from '../../../lib/apiGuard';
import { between, checkMessage, conversations, UUID } from '../../../lib/messages';
import { sendPush } from '../../../lib/push';

export const dynamic = 'force-dynamic';
const PAGE = 50;
const LOOK_BACK = 300;
const PERSON = 'id, display_name, username, avatar_url, role, deactivated_at';
const named = (p) => ({ id: p.id, name: p.display_name || p.username || 'Someone', username: p.username || null, avatarUrl: p.avatar_url || null, role: p.role });

const fail = (message, status) => NextResponse.json({ error: message }, { status });

// GET            the conversations, newest first
// GET ?unread=1  how many messages have not been read
// GET ?with=ID   one conversation (the last 50; ?before=time for older)
// Signed in only, and only ever the caller's own messages.
export async function GET(request) {
  const auth = await verifySession(request);
  if (auth.error) return fail(auth.error, auth.status);
  const me = auth.user.id;
  const admin = getSupabaseAdmin();
  const q = new URL(request.url).searchParams;

  if (q.get('unread')) {
    const { count, error } = await admin.from('messages').select('id', { count: 'exact', head: true }).eq('recipient_id', me).is('read_at', null);
    if (error) return fail('Messages could not be read.', 500);
    return NextResponse.json({ unread: count || 0 });
  }

  const other = q.get('with');
  if (other) {
    if (!UUID.test(other) || other === me) return fail('No such person.', 404);
    const { data: person } = await admin.from('profiles').select(PERSON).eq('id', other).maybeSingle();
    if (!person) return fail('No such person.', 404);
    let query = admin.from('messages').select('id, sender_id, body, created_at, read_at')
      .or(between(me, other))
      .order('created_at', { ascending: false }).limit(PAGE);
    const before = q.get('before');
    if (before && !Number.isNaN(Date.parse(before))) query = query.lt('created_at', new Date(before).toISOString());
    const [{ data: rows, error }, { data: block }] = await Promise.all([
      query,
      admin.from('message_blocks').select('blocker_id').eq('blocker_id', me).eq('blocked_id', other).maybeSingle(),
    ]);
    if (error) return fail('Messages could not be read.', 500);
    if ((rows || []).some((m) => m.sender_id === other && !m.read_at)) {
      await admin.from('messages').update({ read_at: new Date().toISOString() }).eq('recipient_id', me).eq('sender_id', other).is('read_at', null);
    }
    return NextResponse.json({
      with: named(person),
      blocked: Boolean(block),
      more: (rows || []).length === PAGE,
      messages: (rows || []).reverse().map((m) => ({ id: m.id, mine: m.sender_id === me, body: m.body, at: m.created_at })),
    });
  }

  const { data: rows, error } = await admin.from('messages').select('sender_id, recipient_id, body, created_at, read_at')
    .or(`sender_id.eq.${me},recipient_id.eq.${me}`).order('created_at', { ascending: false }).limit(LOOK_BACK);
  if (error) return fail('Messages could not be read.', 500);
  const list = conversations(rows || [], me).slice(0, PAGE);
  const { data: people } = list.length ? await admin.from('profiles').select(PERSON).in('id', list.map((c) => c.userId)) : { data: [] };
  const who = new Map((people || []).map((p) => [p.id, named(p)]));
  return NextResponse.json({ conversations: list.filter((c) => who.has(c.userId)).map((c) => ({ ...c, with: who.get(c.userId) })) });
}

// POST { to, body } — send one. Signed in; 60 in five minutes.
export async function POST(request) {
  const auth = await verifySession(request);
  if (auth.error) return fail(auth.error, auth.status);
  const me = auth.user.id;
  const body = await request.json().catch(() => ({}));
  const asked = checkMessage(body || {}, me);
  if (asked.error) return fail(asked.error, 400);
  const admin = getSupabaseAdmin();
  const stop = await limited(admin, 'message_send', { userId: me });
  if (stop) return stop;

  const [{ data: person }, { data: blocks }] = await Promise.all([
    admin.from('profiles').select(PERSON).eq('id', asked.to).maybeSingle(),
    admin.from('message_blocks').select('blocker_id').or(between(me, asked.to, 'blocker_id', 'blocked_id')).limit(1),
  ]);
  if (!person || person.deactivated_at) return fail('That account cannot be messaged.', 404);
  if (blocks?.length) return fail('You cannot send messages to this person.', 403);

  const { data: row, error } = await admin.from('messages').insert({ sender_id: me, recipient_id: asked.to, body: asked.body }).select('id, body, created_at').single();
  if (error) return fail('Your message did not send. Try again.', 500);
  const from = auth.profile?.display_name || auth.profile?.username || 'Someone';
  await sendPush(admin, asked.to, { title: from, body: asked.body.slice(0, 140), data: { url: `/messages/${me}` } });
  return NextResponse.json({ message: { id: row.id, mine: true, body: row.body, at: row.created_at } });
}

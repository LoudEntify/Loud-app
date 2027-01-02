// lib/push.js — telling a person's phones something arrived, through Expo's
// push service. A message is saved whether or not this works.
import 'server-only';

export async function sendPush(admin, userId, { title, body, data, channelId = 'messages' }) {
  try {
    const { data: rows } = await admin.from('push_tokens').select('token').eq('user_id', userId).limit(10);
    if (!rows?.length) return;
    const res = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(rows.map((r) => ({ to: r.token, title, body, data, channelId, sound: 'default', priority: 'high' }))),
      signal: AbortSignal.timeout(5000),
    });
    const out = await res.json().catch(() => null);
    const gone = (out?.data || []).map((t, i) => (t?.details?.error === 'DeviceNotRegistered' ? rows[i].token : null)).filter(Boolean);
    if (gone.length) await admin.from('push_tokens').delete().in('token', gone);
  } catch (e) {
    console.error('[push] not sent:', e?.message);
  }
}

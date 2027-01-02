import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { between, checkMessage, conversations } from '../lib/messages.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

test('a message needs somebody else, some words, and no more than 1000 of them', () => {
  assert.ok(checkMessage({ to: 'x', body: 'hi' }, A).error);
  assert.ok(checkMessage({ to: A, body: 'hi' }, A).error);
  assert.ok(checkMessage({ to: B, body: '   ' }, A).error);
  assert.ok(checkMessage({ to: B, body: 'a'.repeat(1001) }, A).error);
  assert.deepEqual(checkMessage({ to: B, body: ' hi ' }, A), { to: B, body: 'hi' });
  assert.throws(() => between(A, 'x),or(id.neq.null'));
});

test('the list has one row a person, newest words and the unread count', () => {
  const out = conversations([
    { sender_id: B, recipient_id: A, body: 'two', created_at: '2', read_at: null },
    { sender_id: A, recipient_id: B, body: 'one', created_at: '1', read_at: null },
  ], A);
  assert.deepEqual(out, [{ userId: B, last: 'two', at: '2', mine: false, unread: 1 }]);
});

test('only the two people in a conversation can read it, and only the server writes it', () => {
  const sql = read('supabase/migrations/20270102150000_messages.sql');
  assert.match(sql, /using \(auth\.uid\(\) = sender_id or auth\.uid\(\) = recipient_id\)/);
  assert.match(sql, /revoke all on public\.messages from anon, authenticated/);
  assert.doesNotMatch(sql, /grant (insert|update|delete|all)[^;]*to (anon|authenticated)/);
  for (const t of ['messages', 'message_blocks', 'message_reports', 'push_tokens']) assert.match(sql, new RegExp(`alter table public\\.${t} enable row level security`));
});

test('a name is the same colour on the web as on the phone', async () => {
  const web = await import('../lib/chatColours.js');
  const phone = await import('../native/src/chat/colours.js');
  for (const name of ['You', 'Korey', 'Bunmi', 'Ada 🎤']) assert.equal(web.nameColour(name, false), phone.nameColour(name, false));
});

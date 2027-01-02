'use client';
// Messages on the web: the list of conversations, or one of them. The same
// routes and the same look as the phone app (no bubbles, names in their own
// colour). While the page is open it asks for new ones every few seconds,
// and with the browser's permission it says when one arrives.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/viewerApi';
import { useSession } from '../lib/useSession';
import { nameColour } from '../lib/chatColours';
import { Skeleton, ErrorState, Empty } from './viewer/States';

const CHECK_MS = 5000;
const clock = (iso) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const wrap = { maxWidth: 640, margin: '0 auto', padding: '24px 16px 96px', minHeight: '70dvh', display: 'flex', flexDirection: 'column', gap: 12 };

export default function MessageThread({ withId }) {
  const { session, loading, accessToken } = useSession();
  useEffect(() => { if (!loading && !session) window.location.replace(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`); }, [loading, session]);
  if (loading || !accessToken) return <div style={wrap} role="status" aria-label="Loading messages"><Skeleton h={30} w={160} /><Skeleton h={64} /></div>;
  return withId ? <Thread id={withId} token={accessToken} /> : <List token={accessToken} />;
}

function useAsked(path, token) {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(null);
  const load = useCallback(async () => {
    const r = await api(path, { accessToken: token });
    if (r.ok) { setData(r.data); setFailed(null); } else setFailed(r.data?.error || 'Messages did not load.');
  }, [path, token]);
  useEffect(() => { load(); const t = setInterval(load, CHECK_MS); return () => clearInterval(t); }, [load]);
  return { data, failed, load };
}

function List({ token }) {
  const { data, failed, load } = useAsked('/api/messages', token);
  const [alerts, setAlerts] = useState('default');
  useEffect(() => { setAlerts(typeof Notification === 'undefined' ? 'none' : Notification.permission); }, []);
  const seen = useRef(null);
  useEffect(() => {
    if (!data) return;
    const unread = data.conversations.reduce((n, c) => n + c.unread, 0);
    if (seen.current !== null && unread > seen.current && alerts === 'granted') {
      try { new Notification('Loudentify', { body: 'You have a new message' }); } catch { /* this browser only allows it from a service worker */ }
    }
    seen.current = unread;
  }, [data, alerts]);

  return (
    <div style={wrap}>
      <h1 className="v-h1" style={{ fontSize: 30 }}>Messages</h1>
      {alerts === 'default' && <button className="v-btn v-btn-ghost-light" onClick={() => Notification.requestPermission().then(setAlerts)}>Tell me when a message arrives</button>}
      {failed && !data && <ErrorState title="Messages did not load" body={failed} onRetry={load} />}
      {!data && !failed && <Skeleton h={64} />}
      {data && !data.conversations.length && <Empty title="No messages yet" body="Open an artist's page and press Message. Their replies land here." action="Find artists" actionHref="/search" />}
      {data?.conversations.map((c) => (
        <a key={c.userId} href={`/messages?with=${c.userId}`} className="v-list-row" style={{ minHeight: 56 }}>
          <span className="v-avatar" style={{ width: 44, height: 44 }}>{c.with.avatarUrl ? <img src={c.with.avatarUrl} alt="" /> : c.with.name.slice(0, 1)}</span>
          <span className="v-col" style={{ flex: 1, gap: 0, minWidth: 0 }}>
            <span style={{ fontWeight: 700 }}>{c.with.name}</span>
            <span className="v-muted" style={{ fontSize: 15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.mine ? 'You: ' : ''}{c.last}</span>
          </span>
          {c.unread > 0 && <span aria-label={`${c.unread} unread`} style={{ width: 10, height: 10, borderRadius: 5, background: 'var(--red, #e71d36)' }} />}
        </a>
      ))}
    </div>
  );
}

function Thread({ id, token }) {
  const { data, failed, load } = useAsked(`/api/messages?with=${encodeURIComponent(id)}`, token);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState('');
  const end = useRef(null);
  const count = data?.messages.length || 0;
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [count]);

  async function send(e) {
    e.preventDefault();
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true); setNote('');
    const r = await api('/api/messages', { method: 'POST', accessToken: token, body: { to: id, body } });
    setSending(false);
    if (!r.ok) { setNote(r.data?.error || 'Your message did not send. Try again.'); return; }
    setDraft(''); load();
  }
  async function block() {
    const r = await api('/api/messages/block', { method: 'POST', accessToken: token, body: { userId: id, blocked: !data.blocked } });
    if (r.ok) { setNote(r.data.blocked ? 'Blocked. Neither of you can send to the other.' : 'Unblocked.'); load(); } else setNote(r.data?.error || 'That did not save.');
  }
  async function report(messageId) {
    if (!window.confirm('Report this message? A copy goes to Loudentify to look at.')) return;
    const r = await api('/api/messages/report', { method: 'POST', accessToken: token, body: { messageId } });
    setNote(r.ok ? 'Reported. Thank you.' : r.data?.error || 'That did not send.');
  }

  if (failed && !data) return <div style={wrap}><ErrorState title="Messages did not load" body={failed} onRetry={load} backHref="/messages" backLabel="Messages" /></div>;
  if (!data) return <div style={wrap} role="status" aria-label="Loading conversation"><Skeleton h={30} w={160} /><Skeleton h={64} /></div>;

  return (
    <div style={wrap}>
      <div className="v-row" style={{ gap: 12 }}>
        <a href="/messages" className="v-btn v-btn-ghost-light">Back</a>
        <h1 className="v-h1" style={{ fontSize: 24, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{data.with.name}</h1>
        <button className="v-btn v-btn-ghost-light" onClick={block}>{data.blocked ? 'Unblock' : 'Block'}</button>
      </div>
      <div className="v-col" style={{ gap: 14, flex: 1, justifyContent: 'flex-end' }}>
        {!data.messages.length && <span className="v-muted" style={{ textAlign: 'center' }}>Say hello. Only the two of you can read this.</span>}
        {data.messages.map((m) => (
          <div key={m.id} style={{ alignSelf: m.mine ? 'flex-end' : 'flex-start', textAlign: m.mine ? 'right' : 'left', maxWidth: '82%', overflowWrap: 'anywhere' }}>
            <div style={{ fontWeight: 700, fontSize: 14, color: nameColour(m.mine ? 'You' : data.with.name, true) }}>{m.mine ? 'You' : data.with.name} <span className="v-muted" style={{ fontWeight: 400 }}>{clock(m.at)}</span></div>
            <div style={{ fontSize: 17, whiteSpace: 'pre-wrap' }}>{m.body}</div>
            {!m.mine && <button onClick={() => report(m.id)} className="v-muted" style={{ fontSize: 13, minHeight: 44 }}>Report</button>}
          </div>
        ))}
        <span ref={end} />
      </div>
      <span role="status" className="v-muted">{note}</span>
      <form onSubmit={send} className="v-row" style={{ gap: 8 }}>
        <input aria-label="Message" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={1000} disabled={data.blocked} placeholder={data.blocked ? 'You have blocked this person' : 'Message'} style={{ flex: 1, minWidth: 0, minHeight: 48, borderRadius: 14, border: '1px solid var(--v-line-strong)', background: 'transparent', color: 'inherit', padding: '0 14px', fontSize: 17 }} />
        <button className="v-btn v-btn-teal" disabled={sending || !draft.trim() || data.blocked} data-testid="message-send">Send</button>
      </form>
    </div>
  );
}

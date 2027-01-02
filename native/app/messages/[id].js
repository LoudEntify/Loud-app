// One conversation. Written the way the show chat is: no bubbles, each name
// bold in its own colour, what was said in plain letters. Theirs sit left,
// yours right.
import { useCallback, useEffect, useRef, useState } from 'react';
import { View, ScrollView, Pressable, Alert } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Text, TextInput } from '../../src/ui/Text';
import {
  Screen, Button, ErrorPanel, Skeleton, IconButton, Icon, Avatar,
  color, space, surface, text, face, useKeyboardCover,
} from '../../src/ui';
import { goBack } from '../../src/nav';
import { api } from '../../src/api';
import { useSession } from '../../src/session';
import { checkUnread } from '../../src/notify';
import { nameColour } from '../../src/chat/colours';

const CHECK_MS = 5000;
const clock = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

export default function Thread() {
  const { id } = useLocalSearchParams();
  const { accessToken, session, loading } = useSession();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState('');
  const list = useRef(null);
  const keyboard = useKeyboardCover();

  useEffect(() => { if (!loading && !session) router.replace('/login'); }, [loading, session]);

  const load = useCallback(async () => {
    if (!accessToken) return;
    const r = await api(`/api/messages?with=${id}`, { accessToken });
    if (r.ok) { setData(r.data); setFailed(null); checkUnread(accessToken); }
    else setFailed(r.data?.error || 'We could not load this conversation.');
  }, [accessToken, id]);

  useEffect(() => {
    load();
    const t = setInterval(load, CHECK_MS);
    return () => clearInterval(t);
  }, [load]);

  async function send() {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true); setNote('');
    const r = await api('/api/messages', { method: 'POST', body: { to: id, body }, accessToken });
    setSending(false);
    if (!r.ok) { setNote(r.data?.error || 'Your message did not send. Try again.'); return; }
    setDraft('');
    load();
  }

  async function block() {
    const next = !data?.blocked;
    const r = await api('/api/messages/block', { method: 'POST', body: { userId: id, blocked: next }, accessToken });
    if (r.ok) { setData((d) => ({ ...d, blocked: next })); setNote(next ? 'Blocked. Neither of you can send to the other.' : 'Unblocked.'); }
    else setNote(r.data?.error || 'That did not save.');
  }

  function report(m) {
    Alert.alert('Report this message?', 'A copy goes to Loudentify to look at.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Report', style: 'destructive', onPress: async () => {
        const r = await api('/api/messages/report', { method: 'POST', body: { messageId: m.id }, accessToken });
        setNote(r.ok ? 'Reported. Thank you.' : r.data?.error || 'That did not send.');
      } },
    ]);
  }

  const them = data?.with;
  return (
    <Screen>
      <View ref={keyboard.ref} onLayout={keyboard.onLayout} style={{ flex: 1, paddingTop: 52, paddingBottom: keyboard.cover }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingHorizontal: space.screenEdge }}>
          <IconButton label="Back" onPress={() => goBack('/inbox?tab=messages')}><Icon.Back size={22} color={color.ink} /></IconButton>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={them ? `${them.name}, open their page` : 'Loading'}
            disabled={them?.role !== 'artist' || !them?.username}
            onPress={() => router.push(`/artist/${them.username}`)}
            style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44 }}
          >
            {them ? <Avatar src={them.avatarUrl} name={them.name} size={36} /> : null}
            <Text style={[text.rowTitle, { flex: 1 }]} numberOfLines={1}>{them?.name || ''}</Text>
          </Pressable>
          {them ? <Button kind="quiet" size="chip" onPress={block}>{data.blocked ? 'Unblock' : 'Block'}</Button> : null}
        </View>

        {!data && !failed ? (
          <View style={{ padding: space.screenEdge, gap: space.m, flex: 1 }}>
            <Skeleton width="60%" height={20} /><Skeleton width="40%" height={20} />
          </View>
        ) : (
          <ScrollView
            ref={list}
            style={{ flex: 1 }}
            contentContainerStyle={{ padding: space.screenEdge, gap: space.m, flexGrow: 1, justifyContent: 'flex-end' }}
            onContentSizeChange={() => list.current?.scrollToEnd({ animated: false })}
          >
            {failed ? <ErrorPanel title="Messages did not load" body={failed} onRetry={load} backLabel="Back" onBack={() => goBack('/inbox')} /> : null}
            {data && !data.messages.length ? <Text style={[text.body, { textAlign: 'center' }]}>Say hello. Only the two of you can read this.</Text> : null}
            {(data?.messages || []).map((m) => (
              <Pressable
                key={m.id}
                accessible
                onLongPress={m.mine ? undefined : () => report(m)}
                accessibilityHint={m.mine ? undefined : 'Press and hold to report'}
                style={{ alignSelf: m.mine ? 'flex-end' : 'flex-start', alignItems: m.mine ? 'flex-end' : 'flex-start', maxWidth: '82%', gap: 2 }}
              >
                <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 14, color: nameColour(m.mine ? 'You' : them?.name, false) }}>
                  {m.mine ? 'You' : them?.name} <Text style={{ fontFamily: face.regular, fontWeight: '400', color: color.mutedOnLight }}>{clock(m.at)}</Text>
                </Text>
                <Text style={{ fontFamily: face.regular, fontSize: 18, lineHeight: 23, color: color.ink, textAlign: m.mine ? 'right' : 'left' }}>{m.body}</Text>
              </Pressable>
            ))}
          </ScrollView>
        )}

        {note ? <Text accessibilityLiveRegion="polite" style={[text.supporting, { textAlign: 'center' }]}>{note}</Text> : null}

        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.sm, padding: space.m }}>
          <TextInput
            accessibilityLabel="Message"
            placeholder={data?.blocked ? 'You have blocked this person' : 'Message'}
            placeholderTextColor={color.mutedOnLight}
            editable={!data?.blocked}
            value={draft}
            onChangeText={setDraft}
            multiline
            maxLength={1000}
            style={{ flex: 1, minHeight: 48, maxHeight: 120, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, backgroundColor: surface.quiet, color: color.ink, fontFamily: face.regular, fontSize: 18 }}
          />
          <Button kind="main" size="medium" busy={sending} disabled={!draft.trim() || Boolean(data?.blocked)} onPress={send} testID="message-send">Send</Button>
        </View>
      </View>
    </Screen>
  );
}

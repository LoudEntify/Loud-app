// BlockedWords.dc.html — "Blocking and filters".
//
// Blocked accounts are real (message_blocks): somebody blocked from a
// conversation can be unblocked here. The word filter is not: there is no
// list and nothing that would read one, so there is no box to add a word.
// Somebody who adds the word being used against them would think they were
// protected when they are not.
//
// Back goes to Privacy and safety, which is where the board's own back
// arrow points: this is the one settings screen that is two levels deep.
import { useCallback, useEffect, useState } from 'react';
import { View, ScrollView } from 'react-native';
import { Text } from '../../src/ui/Text';
import { router } from 'expo-router';
import { goBack } from '../../src/nav';
import {
  Screen, Card, Row, ScreenHeader, Icon, Button,
  color, space, text,
} from '../../src/ui';
import { NotStored } from '../../src/settings';
import { api } from '../../src/api';
import { useSession } from '../../src/session';

export default function BlockedWords() {
  const { accessToken } = useSession();
  const [blocked, setBlocked] = useState(null);
  const [note, setNote] = useState('');
  const load = useCallback(async () => {
    if (!accessToken) return;
    const r = await api('/api/messages/block', { accessToken });
    if (r.ok) { setBlocked(r.data.blocked); setNote(''); } else setNote(r.data?.error || 'That could not be read.');
  }, [accessToken]);
  useEffect(() => { load(); }, [load]);
  async function unblock(id) {
    const r = await api('/api/messages/block', { method: 'POST', body: { userId: id, blocked: false }, accessToken });
    if (r.ok) load(); else setNote(r.data?.error || 'That did not save.');
  }
  return (
    <Screen plain>
      <ScrollView contentContainerStyle={{ paddingTop: 52, paddingBottom: 120, gap: space.l }}>
        <ScreenHeader title="Blocking and filters" onBack={() => goBack('/settings/privacy')} />

        <View style={{ paddingHorizontal: space.screenEdge, gap: space.l }}>
          <Card style={{ gap: space.s }}>
            <Text style={text.sectionHeading}>Words you never want to see</Text>
            <Text style={text.body}>
              Comments containing these are hidden from your shows and your
              chat. The person who wrote it is not told.
            </Text>
            <NotStored testID="blocked-words-not-stored">
              There is no word filter in the build yet, so there is nowhere to
              keep a list and nothing that would read it. A list added here
              would not hide anything, which is why there is no box to add one.
            </NotStored>
          </Card>

          <Card style={{ gap: space.s }}>
            <Text style={text.sectionHeading}>Blocked accounts</Text>
            <Text style={text.body}>
              Somebody you block cannot send you messages, and you cannot send
              them any. Block from inside a conversation.
            </Text>
            {(blocked || []).map((p) => (
              <Row key={p.id} title={p.name} right={<Button kind="quiet" size="chip" onPress={() => unblock(p.id)}>Unblock</Button>} />
            ))}
            {blocked && !blocked.length ? <Text style={text.supporting}>You have not blocked anyone.</Text> : null}
            {note ? <Text style={text.supporting}>{note}</Text> : null}
          </Card>

          {/* The one thing that does work, and the only thing worth
              offering on a screen about being got at. */}
          <Row
            icon={<Icon.Warning size={22} color={color.ink} />}
            title="Report a problem"
            subtitle="A person reads these, and acts on them"
            onPress={() => router.push('/settings/privacy')}
          />
          <Text style={text.supporting}>
            If somebody is being abusive in a show, the Report button on the
            show itself is the fastest route: it names the show for us.
          </Text>
        </View>
      </ScrollView>
    </Screen>
  );
}

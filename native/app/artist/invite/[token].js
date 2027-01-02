// An invite to somebody else's show, on the phone.
//
// The website's screen is components/artist/InviteAcceptScreen.jsx. Until
// 30 Dec 2026 the phone had none, so an invite in the inbox could not be
// opened here at all. A group show invite (docs/GROUP_SHOW.md) leads to
// this artist's own screen for that show. A Versus invite is accepted
// here and its Kit Check is on the show's own studio screen.
import { useEffect, useState } from 'react';
import { View, ScrollView } from 'react-native';
import { Text } from '../../../src/ui/Text';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSession } from '../../../src/session';
import { api } from '../../../src/api';
import { Screen, Card } from '../../../src/ui/Surface';
import { Button, Badge } from '../../../src/ui/Button';
import { Skeleton, Empty } from '../../../src/ui/states';
import { color, space, textOnDark } from '../../../src/ui/tokens';

export default function InviteScreen() {
  const { token } = useLocalSearchParams();
  const insets = useSafeAreaInsets();
  const { session, loading, accessToken } = useSession();
  const [invite, setInvite] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  useEffect(() => { if (!loading && !session) router.replace('/login'); }, [loading, session]);
  useEffect(() => {
    if (!accessToken || !token) return;
    api(`/api/performer/invite?token=${encodeURIComponent(String(token))}`, { accessToken }).then((r) => (r.ok ? setInvite(r.data) : setError(r.data?.error || 'This invite is not valid.')));
  }, [accessToken, token]);

  async function accept() {
    setBusy(true);
    const r = await api('/api/artist/invite/accept', { method: 'POST', accessToken, body: { token: String(token) } });
    setBusy(false);
    if (!r.ok) { setError(r.data?.error || 'Could not accept. Try again.'); return; }
    setDone(true);
  }

  if (error && !invite) {
    return <Screen dark><View style={{ padding: space.screenEdge, paddingTop: insets.top + 48 }}><Empty dark title="We could not open this invite" body={error} actionLabel="Back to your inbox" onAction={() => router.replace('/inbox')} testID="invite-error" /></View></Screen>;
  }
  if (loading || !invite) {
    return <Screen dark><View style={{ padding: space.screenEdge, paddingTop: insets.top + 48, gap: space.m }} accessibilityLabel="Loading the invite"><Skeleton height={36} /><Skeleton height={120} /><Skeleton height={52} /></View></Screen>;
  }

  const group = invite.performanceMode === 'group';
  const accepted = done || (group && invite.alreadyClaimed);
  const when = new Date(invite.slatedAt).toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return (
    <Screen dark>
      <ScrollView contentContainerStyle={{ padding: space.screenEdge, paddingTop: insets.top + space.xl, paddingBottom: insets.bottom + space.xxl, gap: space.l }} testID="invite">
        <Badge kind="soon">{group ? 'GROUP SHOW' : 'VERSUS'}</Badge>
        <Text style={textOnDark.screenTitle}>{invite.hostName || 'An artist'} invited you to a {group ? `group show${invite.artists ? ` with ${invite.artists} artists` : ''}` : 'Versus show'}</Text>
        <Card dark style={{ gap: 4 }}>
          <Text style={textOnDark.rowTitle}>{invite.title}</Text>
          <Text style={textOnDark.body}>{when}</Text>
          {invite.durationMinutes ? <Text style={textOnDark.supporting}>{invite.durationMinutes} minutes{invite.genre ? ` · ${invite.genre}` : ''}</Text> : null}
        </Card>
        <View style={{ gap: space.sm }}>
          <Text style={textOnDark.sectionHeading}>{group ? 'How a group show works' : 'How Versus works'}</Text>
          <Text style={textOnDark.body}>{group
            ? 'You each join from your own place. While you talk, everybody is on screen and everybody is heard. The host chooses who performs. The performer has the main screen and is the only one heard; the rest of you are shown small underneath. Wear earphones.'
            : 'You take turns in the spotlight while the other waits in the corner. Fans get one vote each and can change it until voting closes.'}</Text>
        </View>
        {error ? <Text style={[textOnDark.body, { color: color.orange }]} accessibilityRole="alert">{error}</Text> : null}
        {accepted ? (
          <Card dark style={{ gap: space.m }} testID="invite-accepted">
            <Text style={textOnDark.body}>{group ? 'You are in. On the night, open your screen for this show a few minutes early and keep it open.' : 'Accepted. Run Kit Check before the show.'}</Text>
            <Button kind="main" onPress={() => router.replace(group ? `/artist/group/${invite.showId}` : `/artist/console/${invite.showId}`)} testID="open-show">{group ? 'Open my screen for this show' : 'Open the show'}</Button>
          </Card>
        ) : (
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button kind="quietDark" style={{ flex: 1 }} onPress={() => router.replace('/inbox')} testID="invite-later">Not now</Button>
            <Button kind="main" style={{ flex: 1 }} busy={busy} onPress={accept} testID="accept-invite">Accept</Button>
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}

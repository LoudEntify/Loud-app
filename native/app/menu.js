// Menu.dc.html — the short list behind the profile header.
//
// Four rows and a way out. It is deliberately not a settings screen: the
// board keeps it to the things people reach for often, with everything
// else one level down under Settings.
//
// Log out is the one destructive thing here, so it is the only red item
// and it sits apart from the rest.
import { useEffect, useState } from 'react';
import { View, ScrollView } from 'react-native';
import { Text } from '../src/ui/Text';
import { router } from 'expo-router';
import {
  Screen, Avatar, Button, Row, IconButton, Icon,
  color, space, text, useLoadingPhase,
} from '../src/ui';
import { api } from '../src/api';
import { supabase, useSession } from '../src/session';
import { forgetPush } from '../src/notify';

export default function Menu() {
  const { profile, accessToken, session } = useSession();
  const [wallet, setWallet] = useState(null);
  const artist = profile?.role === 'artist';

  useEffect(() => {
    if (!accessToken) return;
    api('/api/viewer/wallet', { accessToken }).then((r) => { if (r.ok) setWallet(r.data); });
  }, [accessToken]);

  async function logOut() {
    // THIS device only. Left to its default, signing out ends the
    // account's sign-in on every device at once: on 1 December Korey
    // logged out on a second phone twenty minutes into a show and the
    // phone running the show was signed out with it. It could no longer
    // reach the console or end the show. "Log out of every device" is
    // its own button, in Settings, Account.
    await forgetPush(accessToken);
    await supabase().auth.signOut({ scope: 'local' });
    router.replace('/discover');
  }

  return (
    <Screen plain>
      <ScrollView contentContainerStyle={{ padding: space.screenEdge, paddingTop: 56, gap: space.l }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
          <Avatar src={profile?.avatar_url} name={profile?.display_name || profile?.username} size={56} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={text.rowTitle} numberOfLines={1}>{profile?.display_name || profile?.username || 'You'}</Text>
            <Text style={text.supporting}>View your profile</Text>
          </View>
          <IconButton label="Close menu" onPress={() => router.back()}>
            <Icon.Close size={22} color={color.ink} />
          </IconButton>
        </View>

        <View style={{ gap: space.s }}>
          <Row
            icon={<Icon.Coin size={22} color={color.ink} />}
            title={artist ? 'Wallet and payouts' : 'Wallet'}
            subtitle={wallet ? `${wallet.balance} tokens` : 'Loading…'}
            onPress={() => router.push(artist ? '/artist/earnings' : '/wallet')}
          />
          <Row
            icon={<Icon.Gear size={22} color={color.ink} />}
            title="Settings"
            subtitle="Your stage, your account, your privacy"
            onPress={() => router.push('/settings')}
          />
          <Row
            icon={<Icon.Doc size={22} color={color.ink} />}
            title="Help and legal"
            subtitle="loudentify.app/help"
            onPress={() => router.push('/settings')}
          />
        </View>

        {session ? (
          <Button kind="quiet" onPress={logOut} textStyle={{ color: color.red }} testID="log-out">Log out</Button>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

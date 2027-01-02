// An invited artist's screen for a group show, on the phone
// (docs/GROUP_SHOW.md). The website's is
// components/artist/GroupGuestScreen.jsx.
//
// A guest has no studio: going live, ending the show, the look and the
// recording are the host's. This screen sends this artist's camera and
// sound into the show once the host has gone live (src/ownCamera.js, the
// hook the studio uses), draws what viewers are seeing, lets them hear
// the others by the rule the finished show follows, and says where they
// are, with "End my turn" while they are the one on stage.
import { useEffect, useReducer, useState } from 'react';
import { View, ScrollView } from 'react-native';
import { Text } from '../../../src/ui/Text';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeepAwake } from 'expo-keep-awake';
import { useSession } from '../../../src/session';
import { useOwnCamera, OWN_CAMERA_LIVE, OWN_CAMERA_FAILED } from '../../../src/ownCamera';
import { useGroupStage } from '../../../src/group/useGroupStage';
import { useGroupVoices } from '../../../src/group/voices';
import { GroupStagePanel } from '../../../src/group/GroupStagePanel';
import { Stage, camerasInRoom } from '../../../src/ui/Stage';
import { Screen, Card } from '../../../src/ui/Surface';
import { Button, Badge } from '../../../src/ui/Button';
import { Skeleton, Empty } from '../../../src/ui/states';
import { color, space, textOnDark } from '../../../src/ui/tokens';
import { onAirLine } from '@loud/lib/board/groupStageWords.js';
import { normaliseOrientation } from '@loud/lib/orientation.js';

export default function GroupGuestScreen() {
  useKeepAwake();
  const { id } = useLocalSearchParams();
  const insets = useSafeAreaInsets();
  const { session, loading, accessToken } = useSession();
  const [notice, setNotice] = useState(null);
  const [, bump] = useReducer((n) => n + 1, 0);
  useEffect(() => { if (!loading && !session) router.replace('/login'); }, [loading, session]);

  // The stage is asked before the camera is up, so the room is passed in once there is one.
  const [room, setRoom] = useState(null);
  const group = useGroupStage({ showId: id, accessToken, enabled: Boolean(accessToken && id), room });
  const stage = group.stage;
  const show = stage?.show || null;
  const live = Boolean(show?.actual_started_at && !show?.actual_ended_at);
  const over = Boolean(show?.actual_ended_at || show?.cancelled_at);
  const orientation = normaliseOrientation(show?.orientation);
  const landscape = orientation === 'landscape';

  const ownCamera = useOwnCamera({ showId: id, accessToken, enabled: Boolean(accessToken && live && stage && !stage.host), orientation });
  const liveRoom = ownCamera.session?.room || null;
  useEffect(() => { setRoom(liveRoom); }, [liveRoom]);
  useEffect(() => {
    if (!liveRoom?.on) return undefined;
    const EVENTS = ['trackSubscribed', 'trackUnsubscribed', 'participantConnected', 'participantDisconnected', 'trackMuted', 'trackUnmuted'];
    for (const e of EVENTS) liveRoom.on(e, bump);
    return () => { for (const e of EVENTS) liveRoom.off?.(e, bump); };
  }, [liveRoom]);
  useGroupVoices(liveRoom, { enabled: live, mySeat: stage?.mySeat || null, view: stage?.view || 'conversation', sound: stage?.sound || 'performer' });
  const inRoom = [...new Set(camerasInRoom(liveRoom).map((c) => c.slot || 'a'))];

  if (group.error && !stage) {
    return <Screen dark><View style={{ padding: space.screenEdge, paddingTop: insets.top + 48 }}><Empty dark title="We could not open this show" body={group.error} actionLabel="Back to your inbox" onAction={() => router.replace('/inbox')} testID="group-error" /></View></Screen>;
  }
  if (loading || !stage) {
    return <Screen dark><View style={{ padding: space.screenEdge, paddingTop: insets.top + 48, gap: space.m }} accessibilityLabel="Loading the show"><Skeleton height={36} /><Skeleton height={320} /><Skeleton height={52} /></View></Screen>;
  }
  if (stage.host) {
    return <Screen dark><View style={{ padding: space.screenEdge, paddingTop: insets.top + 48 }}><Empty dark title="You are the host of this show" body="The host runs the show from the studio." actionLabel="Open the studio" onAction={() => router.replace(`/artist/console/${id}`)} testID="host-to-studio" /></View></Screen>;
  }

  const when = new Date(show.slated_at).toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const cameraLine = ownCamera.elsewhere ? 'You are in this show from another device.'
    : ownCamera.phase === OWN_CAMERA_LIVE ? null
      : ownCamera.phase === OWN_CAMERA_FAILED ? (ownCamera.error || 'Your camera could not join the show.')
        : 'Joining the show with your camera and microphone.';
  return (
    <Screen dark>
      <ScrollView contentContainerStyle={{ padding: space.screenEdge, paddingTop: insets.top + space.l, paddingBottom: insets.bottom + space.xxl, gap: space.l }} testID="group-guest">
        <View style={{ gap: 4 }}>
          <Text style={textOnDark.label}>Group show · you are a guest</Text>
          <Text style={textOnDark.screenTitle}>{show.title}</Text>
          <Text style={textOnDark.supporting}>{when} · {show.duration_minutes} minutes</Text>
        </View>

        {notice ? <Card dark style={{ gap: space.sm, borderColor: color.orange, borderWidth: 1 }}><Text style={textOnDark.body} accessibilityRole="alert">{notice}</Text><Button kind="quietDark" size="medium" onPress={() => setNotice(null)}>Dismiss</Button></Card> : null}

        {over ? (
          <Card dark style={{ gap: space.sm }} testID="group-over">
            <Text style={textOnDark.sectionHeading}>The show has ended</Text>
            <Text style={textOnDark.body}>Thank you for being part of it. The recording belongs to the host.</Text>
            <Button kind="quietDark" onPress={() => router.replace('/profile')}>Back to your profile</Button>
          </Card>
        ) : !live ? (
          <Card dark style={{ gap: space.sm }} testID="group-waiting">
            <Text style={textOnDark.sectionHeading}>Waiting for the host to start</Text>
            <Text style={textOnDark.body}>Keep this screen open. Your camera and microphone come on by themselves when the host goes live, and you will see and hear everybody here.</Text>
            <Text style={textOnDark.supporting}>Wear earphones, so the others are not picked up by your microphone.</Text>
          </Card>
        ) : (
          <View style={{ gap: space.sm }}>
            {cameraLine ? (
              <Card dark style={{ gap: space.sm, borderColor: color.orange, borderWidth: 1 }} testID="group-camera-status">
                <Text style={textOnDark.body}>{cameraLine}</Text>
                {ownCamera.elsewhere ? <Button kind="quietDark" size="medium" onPress={ownCamera.takeOver}>Use this phone instead</Button>
                  : ownCamera.phase === OWN_CAMERA_FAILED ? <Button kind="quietDark" size="medium" onPress={ownCamera.retry}>Try again</Button> : null}
              </Card>
            ) : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <Badge kind="live">LIVE</Badge>
              <Text style={textOnDark.label} testID="group-on-air">{onAirLine(stage)}</Text>
            </View>
            {/* What viewers see, in the show's own shape, so the layout here is the layout that goes out. */}
            <View style={{ alignSelf: 'center', width: '100%', maxWidth: landscape ? 720 : 300, aspectRatio: landscape ? 16 / 9 : 9 / 16, borderRadius: 14, overflow: 'hidden', borderWidth: 2, borderColor: color.red, backgroundColor: color.ink }}>
              <Stage room={liveRoom} group view={stage.view} orientation={orientation} slot={stage.mySeat || 'b'} showId={id} />
            </View>
          </View>
        )}

        {!over ? (
          <View style={{ gap: space.sm }}>
            <Text style={textOnDark.sectionHeading}>The stage</Text>
            <GroupStagePanel stage={stage} inRoom={inRoom} live={live} busy={group.busy} onPerform={group.perform} onTalk={group.talk} onSound={group.setSound} say={setNotice} />
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

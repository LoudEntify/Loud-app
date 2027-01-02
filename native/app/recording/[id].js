// Replays, as a reel inside the app.
//
// Korey, 1 Jan 2027: "Video replay shows on a new browser window rather
// than on the app. It should show as a maximised screen with buttons to
// tap like in normal social media. It should be a reel within the app."
//
// The show that was asked for fills the screen and plays. Swiping up goes
// to the artist's other public replays, then to other artists'. Down the
// right: the artist's picture, Follow, Love, Comments, Share and Sound.
// A tap on the picture pauses it.
//
// Where the file comes from:
//   · the `recordings` row, read under row-level security;
//   · GET /api/recordings/[id]/url?purpose=play → a signed address that
//     lasts long enough to watch. The app never holds a storage path.
//   · a show that went out on YouTube plays in YouTube's player, and
//     nothing is ever drawn over that frame: its buttons sit under it.
import { useCallback, useEffect, useRef, useState } from 'react';
import { View, FlatList, Pressable, ScrollView, Animated, Share as RNShare } from 'react-native';
import { Text } from '../../src/ui/Text';
import { useLocalSearchParams, router, useIsFocused } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import {
  Screen, Sheet, Avatar, Button, Field, ErrorPanel, Spinner, Icon, FloatPressable, glow, overPicture,
  color, space, playerFrame, textOnDark, face,
} from '../../src/ui';
import { Player } from '../../src/player/PlayerSource';
import { LoopVideo, CAN_PLAY } from '../../src/player/LoopVideo';
import { ChatLine } from '../../src/chat/ChatLine';
import { api } from '../../src/api';
import { supabase, AUTH_CONFIGURED, useSession } from '../../src/session';
import { API_BASE } from '../../src/config';
import { report } from '../../src/report';
import { reelOrder } from '@loud/lib/reel.js';
import { didNotSave } from '@loud/lib/clips.js';

const FILL = { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 };
const COLUMNS = 'id, show_id, artist_id, title, recorded_at, duration_ms, visibility, size_bytes, ended_reason';
const CLIP_COLUMNS = 'id, show_id, artist_id, title, created_at, start_ms, end_ms, visibility';
// A saved clip plays in the same reel as a whole replay.
const asClip = (c) => ({ ...c, isClip: true, recorded_at: c.created_at, duration_ms: c.end_ms - c.start_ms });
const onDate = (iso) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

export default function Reel() {
  const { id, kind } = useLocalSearchParams();
  const { session, accessToken, loading: sessionLoading } = useSession();
  const focused = useIsFocused();
  const [items, setItems] = useState(null);
  const [failure, setFailure] = useState(null);     // 'notfound' | 'load'
  const [box, setBox] = useState(null);
  const [at, setAt] = useState(0);
  const [sound, setSound] = useState(true);

  const load = useCallback(async () => {
    setFailure(null);
    if (!AUTH_CONFIGURED) { setFailure('load'); return; }
    const sb = supabase();
    const me = session?.user?.id || null;
    const { data: asked, error } = kind === 'clip'
      ? await sb.from('clips').select(CLIP_COLUMNS).eq('id', id).maybeSingle()
      : await sb.from('recordings').select(COLUMNS).eq('id', id).maybeSingle();
    // A private replay and a deleted one look the same through row-level
    // security: either way there is nothing here for this person.
    if (error) { setFailure('load'); return; }
    if (!asked) { setFailure('notfound'); return; }
    // Everyone's public replays and clips, and all of your own: row-level
    // security would refuse anyone else's private ones whatever was asked.
    const mine = (q) => (me ? q.or(`visibility.eq.public,artist_id.eq.${me}`) : q.eq('visibility', 'public'));
    const [{ data: whole }, { data: cut }] = await Promise.all([
      mine(sb.from('recordings').select(COLUMNS)).order('recorded_at', { ascending: false }).limit(40),
      mine(sb.from('clips').select(CLIP_COLUMNS)).not('storage_path', 'is', null).order('created_at', { ascending: false }).limit(40),
    ]);
    const first = kind === 'clip' ? asClip(asked) : asked;
    // One that never reached storage has nothing to swipe to.
    const others = [...(whole || []).filter((r) => !didNotSave(r)), ...(cut || []).map(asClip)];
    setItems(reelOrder(first, others, me));
  }, [id, kind, session?.user?.id]);

  useEffect(() => { if (!sessionLoading) load(); }, [sessionLoading, load]);

  const onViewable = useRef(({ viewableItems }) => {
    const first = viewableItems?.[0];
    if (first && first.index != null) setAt(first.index);
  }).current;

  if (failure) {
    return (
      <Screen dark>
        <View style={{ flex: 1, justifyContent: 'center', padding: space.xl }}>
          <ErrorPanel
            title={failure === 'notfound' ? 'We could not find this replay' : 'We could not load this replay'}
            body={failure === 'notfound' ? 'The link may be wrong, or the artist keeps it private.' : 'It may be the connection. Try again.'}
            onRetry={failure === 'load' ? load : undefined}
            backLabel="Back"
            onBack={() => router.back()}
          />
        </View>
      </Screen>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: color.inkDeep }} onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })} testID="reel">
      {!items || !box ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><Spinner /></View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(r) => r.id}
          pagingEnabled
          decelerationRate="fast"
          snapToInterval={box.h}
          showsVerticalScrollIndicator={false}
          windowSize={3}
          initialNumToRender={1}
          maxToRenderPerBatch={2}
          getItemLayout={(_, index) => ({ length: box.h, offset: box.h * index, index })}
          onViewableItemsChanged={onViewable}
          viewabilityConfig={{ itemVisiblePercentThreshold: 80 }}
          extraData={`${at}:${sound}:${focused}:${accessToken || ''}`}
          renderItem={({ item, index }) => (
            <ReelItem
              recording={item}
              width={box.w}
              height={box.h}
              active={index === at && focused}
              sound={sound}
              onSound={() => setSound((s) => !s)}
              session={session}
              accessToken={accessToken}
            />
          )}
        />
      )}
      <FloatPressable
        accessibilityRole="button"
        accessibilityLabel="Back"
        onPress={() => router.back()}
        testID="reel-back"
        style={{ position: 'absolute', left: 12, top: 52, width: 44, height: 44, alignItems: 'center', justifyContent: 'center', ...glow('porcelain', { radius: 12 }) }}
      >
        <Icon.Back size={22} color={color.porcelain} />
      </FloatPressable>
    </View>
  );
}

/** One replay, one screen. Only the one in front holds a video player. */
function ReelItem({ recording, width, height, active, sound, onSound, session, accessToken }) {
  const [show, setShow] = useState(null);
  const [url, setUrl] = useState(null);
  const [problem, setProblem] = useState(null);
  const [comments, setComments] = useState(null);
  const [sheet, setSheet] = useState(false);
  const [following, setFollowing] = useState(false);
  const [loved, setLoved] = useState(false);
  const [draft, setDraft] = useState('');
  const [note, setNote] = useState(null);
  const playerRef = useRef(null);          // the YouTube player
  const positionRef = useRef(0);           // milliseconds into a file replay
  const heart = useRef(new Animated.Value(0)).current;

  const say = (t) => { setNote(t); setTimeout(() => setNote(null), 2500); };

  const load = useCallback(async () => {
    setProblem(null);
    const sb = supabase();
    const [artist, parent, live, signed] = await Promise.all([
      sb.from('public_profiles').select('id, display_name, username, avatar_url').eq('id', recording.artist_id).maybeSingle(),
      recording.show_id ? sb.from('shows').select('id, title, delivery, youtube_video_id, orientation, performance_mode, room_name').eq('id', recording.show_id).maybeSingle() : Promise.resolve({ data: null }),
      sb.from('shows').select('id').eq('artist_id', recording.artist_id).not('actual_started_at', 'is', null).is('actual_ended_at', null).is('cancelled_at', null).limit(1),
      api(recording.isClip ? `/api/clips/${recording.id}/url` : `/api/recordings/${recording.id}/url?purpose=play`, { accessToken }),
    ]);
    const s = { ...(parent.data || {}), artist: artist.data || null, liveId: live.data?.[0]?.id || null };
    setShow(s);
    if (signed.ok && signed.data?.url) setUrl(signed.data.url);
    else if (!s.youtube_video_id) setProblem(signed.status === 401 || signed.status === 403 ? 'The artist keeps this one private.' : 'This replay would not load.');
    if (recording.show_id) {
      const c = await api(`/api/viewer/comments?show=${recording.show_id}`);
      setComments(c.ok ? (c.data?.comments || []) : []);
    } else setComments([]);
  }, [recording, accessToken]);

  // Asked for when the replay comes to the front, so a swipe past costs nothing.
  useEffect(() => { if (active && !url) load(); }, [active, load, url]);

  useEffect(() => {
    const me = session?.user?.id;
    if (!me || !active) return;
    supabase().from('follows').select('artist_id').eq('follower_id', me).eq('artist_id', recording.artist_id).maybeSingle()
      .then(({ data }) => setFollowing(!!data), () => {});
  }, [session, active, recording.artist_id]);

  const signedIn = (trigger, fn) => () => (session ? fn() : router.push(`/signup?trigger=${trigger}`));
  const position = async () => (show?.youtube_video_id ? (await playerRef.current?.positionMs?.()) ?? null : positionRef.current);

  const follow = signedIn('follow', async () => {
    const next = !following;
    setFollowing(next);
    const sb = supabase();
    const { error } = next
      ? await sb.from('follows').upsert({ follower_id: session.user.id, artist_id: recording.artist_id }, { onConflict: 'follower_id,artist_id', ignoreDuplicates: true })
      : await sb.from('follows').delete().eq('follower_id', session.user.id).eq('artist_id', recording.artist_id);
    if (error) { setFollowing(!next); say('That did not save. Try again.'); }
  });

  // A love is a reaction on the show, stamped with the moment in the replay.
  const love = signedIn('comment', async () => {
    setLoved(true);
    heart.setValue(0);
    Animated.timing(heart, { toValue: 1, duration: 1100, useNativeDriver: true }).start();
    const r = await api('/api/reactions', { method: 'POST', accessToken, body: { reactions: [{ show_id: recording.show_id, emoji: '❤️', offset_ms: await position(), room_name: show?.room_name }] } });
    if (!r.ok) { setLoved(false); say('That did not send.'); }
  });

  const send = signedIn('comment', async () => {
    const body = draft.trim();
    if (!body) return;
    const r = await api('/api/viewer/comments', { method: 'POST', accessToken, body: { showId: recording.show_id, body, playbackPositionMs: await position() } });
    if (!r.ok) { say(r.data?.error || 'We could not send that. Try again.'); return; }
    setDraft('');
    setComments((c) => [...(c || []), r.data.comment]);
  });

  // The artist gets the edit page: trim, name, save as a clip, send.
  // Everyone else shares the link.
  const mine = session?.user?.id === recording.artist_id;
  const share = () => {
    if (mine) { router.push(recording.isClip ? `/clip/edit/${recording.id}?kind=clip` : `/clip/edit/${recording.id}`); return; }
    const link = `${API_BASE}/${recording.isClip ? 'clip' : 'watch'}/${recording.id}`;
    RNShare.share({ url: link, message: link }).catch(() => { /* the person closed the sheet */ });
  };

  const [open, setOpen] = useState(recording.visibility === 'public');
  const toggleOpen = async () => {
    const next = !open;
    setOpen(next);
    const { error } = await supabase().from(recording.isClip ? 'clips' : 'recordings').update({ visibility: next ? 'public' : 'private' }).eq('id', recording.id);
    if (error) { setOpen(!next); say('That did not save. Try again.'); return; }
    say(next ? 'Public. It can appear on Discover.' : 'Private. Only you can see it.');
  };

  const artist = show?.artist;
  const name = artist?.display_name || 'Artist';
  const youtube = show?.youtube_video_id ? { ...show, delivery: 'youtube' } : null;
  const ytWidth = Math.max(playerFrame.min.w, Math.min(playerFrame.phone.w, width - 32));
  const ytHeight = Math.max(playerFrame.min.h, Math.min(Math.round((ytWidth * 16) / 9), height - 320));

  const actions = (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={`${name}, open their page`} onPress={() => (show?.liveId ? router.push(`/show/${show.liveId}`) : artist?.username && router.push(`/artist/${artist.username}`))} style={{ alignItems: 'center', paddingBottom: 6 }}>
        <Avatar src={artist?.avatar_url} name={name} size={54} live={Boolean(show?.liveId)} />
      </Pressable>
      {session?.user?.id !== recording.artist_id ? (
        <Action label={following ? 'Following' : 'Follow'} tone="teal" on={following} onPress={follow} testID="reel-follow">
          {following ? <Icon.Check size={24} color={color.porcelain} /> : <Icon.Plus size={24} color={color.porcelain} />}
        </Action>
      ) : null}
      {recording.show_id ? (
        <>
          <Action label={loved ? 'Loved' : 'Love'} tone="red" on={loved} onPress={love} testID="reel-love">
            <Icon.Heart size={24} color={loved ? color.red : color.porcelain} />
          </Action>
          <Action label={comments?.length ? String(comments.length) : 'Comment'} tone="violet" onPress={() => setSheet(true)} testID="reel-comments">
            <Icon.Chat size={24} color={color.porcelain} />
          </Action>
        </>
      ) : null}
      {mine ? (
        <Action label={open ? 'Public' : 'Private'} tone="orange" on={open} onPress={toggleOpen} testID="reel-visibility">
          <Icon.Eye size={24} color={color.porcelain} />
        </Action>
      ) : null}
      <Action label="Share" tone="blue" onPress={share} testID="reel-share">
        <Icon.Share size={24} color={color.porcelain} />
      </Action>
      {youtube ? null : (
        <Action label={sound ? 'Sound' : 'Muted'} tone="porcelain" onPress={onSound} testID="reel-sound">
          {sound ? <Icon.Sound size={24} color={color.porcelain} /> : <Icon.SoundOff size={24} color={color.porcelain} />}
        </Action>
      )}
    </>
  );

  const words = (
    <View style={{ gap: 4 }}>
      <Text style={[{ fontFamily: face.bold, fontWeight: '700', fontSize: 20, color: color.porcelain }, overPicture]} numberOfLines={1}>{name}</Text>
      <Text style={[{ fontFamily: face.regular, fontSize: 17, color: color.porcelain }, overPicture]} numberOfLines={2}>{recording.title}</Text>
      <Text style={[{ fontFamily: face.regular, fontSize: 14, color: color.porcelain }, overPicture]}>{recording.isClip ? 'Clip' : 'Replay'} · {onDate(recording.recorded_at)}</Text>
    </View>
  );

  return (
    <View style={{ width, height, overflow: 'hidden' }}>
      {youtube ? (
        // Nothing over YouTube's frame: everything else goes under it.
        <View style={{ flex: 1, paddingTop: 104, paddingHorizontal: space.l, gap: space.m, alignItems: 'center' }}>
          <View style={{ width: ytWidth, height: ytHeight }}>
            {active ? <Player ref={playerRef} show={youtube} width={ytWidth} height={ytHeight} /> : null}
          </View>
          <View style={{ alignSelf: 'stretch' }}>{words}</View>
          <View style={{ flexDirection: 'row', gap: 10, justifyContent: 'center' }}>{actions}</View>
        </View>
      ) : (
        <>
          {url && active && CAN_PLAY ? (
            <LoopVideo url={url} sound={sound} portrait={show?.orientation !== 'landscape'} positionRef={positionRef} onFailed={() => { setUrl(null); setProblem('This replay stopped loading.'); report('replay', { failed: true }, recording.show_id); }} />
          ) : null}
          <LinearGradient pointerEvents="none" colors={['rgba(1,22,39,0.6)', 'rgba(1,22,39,0)']} style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 140 }} />
          <LinearGradient pointerEvents="none" colors={['rgba(1,22,39,0)', 'rgba(1,22,39,0.8)']} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 300 }} />

          {active && !url && !problem ? <View pointerEvents="none" style={[FILL, { alignItems: 'center', justifyContent: 'center' }]}><Spinner /></View> : null}
          {problem || !CAN_PLAY ? (
            <View style={[FILL, { justifyContent: 'center', padding: space.xl }]}>
              <ErrorPanel title={CAN_PLAY ? problem : 'Update the app to watch replays'} body={CAN_PLAY ? 'Swipe up for the next one.' : 'This version cannot play video.'} onRetry={CAN_PLAY ? load : undefined} />
            </View>
          ) : null}

          <Animated.View pointerEvents="none" style={{ position: 'absolute', right: 30, bottom: 300, opacity: heart.interpolate({ inputRange: [0, 0.1, 0.8, 1], outputRange: [0, 1, 1, 0] }), transform: [{ translateY: heart.interpolate({ inputRange: [0, 1], outputRange: [0, -180] }) }] }}>
            <Icon.Heart size={26} color={color.red} />
          </Animated.View>

          <View style={{ position: 'absolute', right: 10, bottom: 36, width: 68, gap: 14 }}>{actions}</View>
          <View style={{ position: 'absolute', left: space.l, right: 90, bottom: 36 }} pointerEvents="none">{words}</View>
        </>
      )}

      {note ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: space.l, right: space.l, top: 108, padding: space.m, borderRadius: 14, backgroundColor: color.porcelain }}>
          <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 16, color: color.ink, textAlign: 'center' }} accessibilityLiveRegion="polite">{note}</Text>
        </View>
      ) : null}

      {sheet ? (
        <Sheet dark label="Comments" onDismiss={() => setSheet(false)}>
          <Text style={textOnDark.sectionHeading}>Comments</Text>
          <ScrollView style={{ maxHeight: 300 }} nestedScrollEnabled contentContainerStyle={{ gap: space.sm }}>
            {(comments || []).length
              ? comments.map((c) => <ChatLine key={c.id} author={c.author} body={c.body} />)
              : <Text style={textOnDark.supporting} testID="recording-no-comments">Nobody said anything yet. Leave the first word.</Text>}
          </ScrollView>
          <Field dark value={draft} onChangeText={setDraft} placeholder="Add a comment" testID="recording-comment" />
          <Button kind="main" size="medium" onPress={send} disabled={!draft.trim()}>Send</Button>
        </Sheet>
      ) : null}
    </View>
  );
}

function Action({ label, tone, on = false, onPress, children, testID }) {
  return (
    <FloatPressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: on }} onPress={onPress} testID={testID} style={{ alignItems: 'center', gap: 3, minWidth: 52 }}>
      <View style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center', ...glow(tone, { radius: 14, strong: on }) }}>{children}</View>
      <Text style={[{ fontFamily: face.regular, fontSize: 13, color: color.porcelain }, overPicture]} numberOfLines={1}>{label}</Text>
    </FloatPressable>
  );
}

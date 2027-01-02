// Main.dc.html / Discover-Preview.dc.html / DiscoverEmpty.dc.html —
// the feed, in all three of its states.
//
// One show per swipe, playing full screen, with the artist's name and the
// show title over the bottom of the picture and a column of actions down
// the right. A signed-out viewer gets sixty seconds across the whole feed
// (PreviewMeter, shared with the web), a quiet chip when the minute is
// nearly up, and the sign-up sheet when it is.
//
// The scrims matter: the board puts a dark gradient over the top 150px and
// another over the bottom 420px, so white text stays readable whatever the
// video behind it is doing. Without them the copy disappears against a
// bright stage.
import { useEffect, useRef, useState, useCallback } from 'react';
import { View, FlatList, Pressable, useWindowDimensions, Share as RNShare } from 'react-native';
import { Text } from '../../src/ui/Text';
import { router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import {
  Screen, Avatar, Button, Badge, Empty, ErrorPanel, Skeleton, Icon,
  color, space, size, text, textOnDark, face, useLoadingPhase,
} from '../../src/ui';
import { API_BASE } from '../../src/config';
import { api } from '../../src/api';
import { useUnread } from '../../src/notify';
import { useSession, supabase } from '../../src/session';
import { PreviewMeter } from '../../src/shared';
import { Player } from '../../src/player/PlayerSource';
import { ShowCover } from '../../src/ShowCover';
import { useFreshOnFocus } from '../../src/useFreshOnFocus';
import { report } from '../../src/report';
import { sameFeed, placeAfterReload, cardKey } from '@loud/lib/freshList.js';
import { FloatPressable, glow } from '../../src/ui/Float';
import { LoopVideo, CAN_PLAY } from '../../src/player/LoopVideo';
import { countdownText } from '@loud/lib/countdown.js';

export default function Discover() {
  const unread = useUnread();
  const { width, height: windowHeight } = useWindowDimensions();
  const [boxHeight, setBoxHeight] = useState(0);
  const height = boxHeight || windowHeight;
  const { session, accessToken, loading } = useSession();
  const [cards, setCards] = useState(null);
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState(0);
  const [chip, setChip] = useState(false);
  const [expired, setExpired] = useState(false);
  const meter = useRef(new PreviewMeter());
  const phase = useLoadingPhase(cards === null && !failed);

  const list = useRef(null);
  const cardsRef = useRef(null);
  const activeRef = useRef(0);
  activeRef.current = active;
  const [pulling, setPulling] = useState(false);

  // ── THE FEED KEEPS UP ───────────────────────────────────────
  // Until 2 December this ran once, when the app opened. A show booked
  // after that was not on Discover until the app was closed and opened
  // again, which is why Korey's cover never appeared here: staging shows
  // the phone asking for the cover on the booking form and never again.
  // Now it asks when Discover comes into view, when the app comes back
  // to the front, every twenty seconds while it is being looked at, and
  // when the list is pulled down (lib/freshList.js).
  const load = useCallback(async () => {
    const r = await api('/api/viewer/feed', { accessToken });
    if (!r.ok) {
      // A reload that fails leaves what is on screen alone.
      if (!cardsRef.current?.length) { setFailed(true); setCards((c) => c || []); }
      return;
    }
    setFailed(false);
    const next = r.data.cards || [];
    const before = cardsRef.current;
    if (sameFeed(before, next)) return;
    // The card being watched stays the card being watched, wherever
    // it has moved to in the new list.
    const at = placeAfterReload(before, next, activeRef.current);
    cardsRef.current = next;
    setCards(next);
    report('discover_feed', { cards: next.length, live: next.filter((c) => c.kind === 'live').length, covers: next.filter((c) => c.show?.cover_url).length });
    if (at !== activeRef.current) {
      setActive(at);
      requestAnimationFrame(() => { try { list.current?.scrollToOffset({ offset: at * heightRef.current, animated: false }); } catch { /* the list has gone */ } });
    }
  }, [accessToken]);
  const heightRef = useRef(height);
  heightRef.current = height;

  // Also whether Discover is the screen in front. A card plays its
  // show only then: Discover stays in memory behind every other screen,
  // and until now its front card went on playing there, joined to the
  // show's room and making sound behind whatever was open on top of it.
  const focused = useFreshOnFocus(load, { enabled: !loading });

  // The free minute, counted across cards rather than per card.
  useEffect(() => {
    if (session || loading) return undefined;
    const t = setInterval(() => {
      if (meter.current.expired()) setExpired(true);
      else if (meter.current.chipDue()) setChip(true);
    }, 1000);
    return () => clearInterval(t);
  }, [session, loading]);

  if (phase !== 'done' && phase !== 'slow') return <FeedSkeleton />;

  if (failed && !cards?.length) {
    return (
      <Screen dark>
        <View style={{ flex: 1, justifyContent: 'center', padding: space.l }}>
          <ErrorPanel
            title="We could not load Discover"
            body="It may be the connection. Try again, or see what is on Live."
            onRetry={load}
            backLabel="Open Live"
            onBack={() => router.push('/live')}
          />
        </View>
      </Screen>
    );
  }

  if (!cards.length) {
    // DiscoverEmpty.dc.html: say what is not here, then the one action.
    return (
      <Screen dark>
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <Empty
            dark
            icon={<Icon.Eye size={24} color={color.ink} />}
            title="Nothing here yet"
            body="Live shows, upcoming shows and videos artists make public appear here. Pull down to look again."
            actionLabel="See what is coming"
            onAction={() => router.push('/live')}
            testID="discover-empty"
          />
        </View>
      </Screen>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: color.ink }} onLayout={(e) => setBoxHeight(Math.round(e.nativeEvent.layout.height))}>
      <FlatList
        ref={list}
        data={cards}
        keyExtractor={(c) => cardKey(c)}
        refreshing={pulling}
        onRefresh={async () => { setPulling(true); await load(); setPulling(false); }}
        getItemLayout={(_, index) => ({ length: height, offset: height * index, index })}
        pagingEnabled
        nestedScrollEnabled
        decelerationRate="fast"
        snapToInterval={height}
        extraData={`${active}:${focused}:${height}:${accessToken || ''}`}
        showsVerticalScrollIndicator={false}
        onMomentumScrollEnd={(e) => setActive(Math.round(e.nativeEvent.contentOffset.y / height))}
        renderItem={({ item, index }) => (
          <FeedCard
            card={item}
            active={index === active && focused}
            width={width}
            height={height}
            accessToken={accessToken}
            session={session}
            onState={(s) => meter.current.onPlayerState(s)}
          />
        )}
      />

      {chip && !session && !expired ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/signup?trigger=timer')}
          style={{ position: 'absolute', left: space.l, right: space.l, top: 60, paddingHorizontal: space.l, paddingVertical: space.m, borderRadius: 12, backgroundColor: color.porcelain, gap: 2 }}
        >
          <Text style={[text.rowTitle, { fontSize: 17 }]}>Sign up free to keep watching</Text>
          <Text style={text.supporting}>Your free minute ends in {Math.max(0, Math.ceil(meter.current.remainingMs() / 1000))} seconds</Text>
        </Pressable>
      ) : null}

      {expired && !session ? (
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, top: '45%', backgroundColor: color.mist, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: space.xl, gap: space.m }}>
          <View style={{ alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: 'rgba(1,22,39,0.2)' }} />
          <Text style={[text.screenTitle, { fontSize: 30 }]}>Your free minute is up</Text>
          <Text style={text.body}>Sign up in under a minute and the music carries on from here.</Text>
          <Button kind="main" onPress={() => router.push('/signup?trigger=timer')}>Keep watching, free</Button>
          <Button kind="quiet" size="medium" onPress={() => router.push('/login')}>I already have an account</Button>
        </View>
      ) : null}
    </View>
  );
}

function FeedCard({ card, active, width, height, onState, accessToken, session }) {
  // Whether the live show on this card has a picture yet. Until it
  // does, the show's cover stays up instead of an empty dark screen.
  const [picture, setPicture] = useState(false);
  useEffect(() => { if (!active) setPicture(false); }, [active]);
  const show = card.show;
  const rec = card.recording;
  const artist = show?.artist || rec?.artist;
  const live = card.kind === 'live';
  const versus = show?.performance_mode === 'versus';
  const name = versus
    ? `${artist?.display_name || 'Artist A'} vs ${show?.artist_b?.display_name || 'Artist B'}`
    : artist?.display_name || show?.artist_name || 'Artist';

  // A public replay or clip plays where it is, like any feed.
  const video = card.kind === 'recording' || card.kind === 'clip';
  const [url, setUrl] = useState(null);
  const [sound, setSound] = useState(true);
  useEffect(() => {
    if (!video || !active || !rec?.id || url) return undefined;
    let gone = false;
    api(card.kind === 'clip' ? `/api/clips/${rec.id}/url` : `/api/recordings/${rec.id}/url?purpose=play`, { accessToken })
      .then((r) => { if (!gone && r.ok) setUrl(r.data.url); });
    return () => { gone = true; };
  }, [video, active, rec?.id, url, card.kind, accessToken]);
  const replayHref = rec?.id ? `/recording/${rec.id}${card.kind === 'clip' ? '?kind=clip' : ''}` : null;
  const own = rec && session?.user?.id === rec.artist_id;
  const shareIt = () => {
    if (own) { router.push(card.kind === 'clip' ? `/clip/edit/${rec.id}?kind=clip` : `/clip/edit/${rec.id}`); return; }
    const link = show?.id ? `${API_BASE}/s/${show.id}` : rec?.id ? `${API_BASE}/${card.kind === 'clip' ? 'clip' : 'watch'}/${rec.id}` : null;
    if (link) RNShare.share({ url: link, message: link }).catch(() => {});
  };

  return (
    <View style={{ width, height, backgroundColor: color.ink, justifyContent: 'flex-end', overflow: 'hidden' }}>
      {video && active && url && CAN_PLAY ? (
        <LoopVideo url={url} sound={sound} onPlaying={(p) => onState(p ? 'playing' : 'paused')} onFailed={() => setUrl(null)} testID="discover-video" />
      ) : null}
      {live && active ? (
        <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center' }}>
          <Player show={show} width={Math.min(width, (height * 9) / 16)} height={height} onState={onState} onPicture={setPicture} />
        </View>
      ) : null}

      {/* The show's cover: the artist's advert for it. It is up whenever
          the show itself is not on this card, which includes a live show
          whose picture has not arrived yet. A video plays only on the
          card in front, silently until its speaker is pressed. Drawn
          after the player so it is on top of the player's empty space;
          it is taken away the moment there is a picture. */}
      {!(live && active && picture) && show?.cover_url ? (
        <ShowCover url={show.cover_url} active={active} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} soundCorner={{ left: space.l, top: 52 }} />
      ) : null}

      {/* The two scrims from the board, so the copy stays readable. */}
      {card.kind === 'soon' ? <Countdown show={show} name={name} session={session} /> : null}

      <LinearGradient pointerEvents="none" colors={['rgba(1,22,39,0.75)', 'rgba(1,22,39,0)']} style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 150 }} />
      <LinearGradient pointerEvents="none" colors={['rgba(1,22,39,0)', 'rgba(1,22,39,0.9)']} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 420 }} />

      {/* Search and Inbox, top right. */}
      <View pointerEvents="box-none" style={{ position: 'absolute', left: space.l, right: space.l, top: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: space.sm }}>
        <OverAction label="Search" onPress={() => router.push('/search')}><Icon.Search size={22} color={color.porcelain} /></OverAction>
        <OverAction label={unread ? `Inbox, ${unread} unread messages` : 'Inbox'} onPress={() => router.push(unread ? '/inbox?tab=messages' : '/inbox')}>
          <Icon.Bell size={22} color={color.porcelain} />
          {unread ? <View style={{ position: 'absolute', top: 8, right: 8, width: 10, height: 10, borderRadius: 5, backgroundColor: color.red }} /> : null}
        </OverAction>
      </View>

      {/* The column of actions down the right. */}
      <View style={{ position: 'absolute', right: space.m, bottom: 132, alignItems: 'center', gap: space.xl }}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${name}, open their page`} onPress={() => artist?.username && router.push(`/artist/${artist.username}`)} style={{ alignItems: 'center', paddingBottom: 4 }}>
          <Avatar src={artist?.avatar_url} name={name} size={56} live={live} />
        </Pressable>
        <ColumnAction label="Share" onPress={shareIt}><Icon.Share size={22} color={color.porcelain} /></ColumnAction>
        {video ? (
          <ColumnAction label={sound ? 'Sound' : 'Muted'} onPress={() => setSound((x) => !x)}>
            {sound ? <Icon.Sound size={22} color={color.porcelain} /> : <Icon.SoundOff size={22} color={color.porcelain} />}
          </ColumnAction>
        ) : null}
      </View>

      <View style={{ paddingLeft: space.l, paddingRight: 84, paddingBottom: 104, gap: space.s }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          {live ? <Badge kind="live" /> : <Badge kind="soon">{card.kind === 'soon' ? 'UPCOMING' : card.kind === 'clip' ? 'CLIP' : 'REPLAY'}</Badge>}
          {versus ? <Badge kind="versus" /> : null}
          {live && show?.viewers != null ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, backgroundColor: 'rgba(1,22,39,0.6)' }}>
              <Icon.Eye size={16} color={color.porcelain} />
              <Text style={{ fontFamily: face.regular, fontSize: 14, color: color.porcelain }}>{show.viewers} watching</Text>
            </View>
          ) : null}
        </View>

        <Text style={[textOnDark.screenTitle, { fontSize: 28 }]} numberOfLines={2}>{name}</Text>
        <Text style={[textOnDark.body, { fontSize: 18 }]} numberOfLines={2}>{show?.title || rec?.title}</Text>

        {show?.genre ? (
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Pill>{show.genre}</Pill>
            <Pill>{versus ? 'Versus' : 'Solo show'}</Pill>
          </View>
        ) : null}

        {live ? (
          <Button kind="main" onPress={() => router.push(`/show/${show.id}`)} style={{ marginTop: 6 }} testID="join-show">Join the show</Button>
        ) : card.kind === 'soon' ? (
          <Button kind="quietDark" onPress={() => router.push(`/show/${show.id}`)} style={{ marginTop: 6 }}>See the show</Button>
        ) : (
          <Button kind="quietDark" onPress={() => replayHref && router.push(replayHref)} style={{ marginTop: 6 }}>Open full screen</Button>
        )}
      </View>
    </View>
  );
}

/** The banner for a show that has not started: its cover, and the clock. */
function Countdown({ show, name, session }) {
  const [now, setNow] = useState(Date.now());
  const [reminded, setReminded] = useState(false);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const left = Date.parse(show.slated_at) - now;

  async function remind() {
    if (!session?.user?.id) { router.push('/signup?trigger=remind'); return; }
    const next = !reminded;
    setReminded(next);
    const sb = supabase();
    const { error } = next
      ? await sb.from('show_reminders').upsert({ user_id: session.user.id, show_id: show.id }, { onConflict: 'user_id,show_id', ignoreDuplicates: true })
      : await sb.from('show_reminders').delete().eq('user_id', session.user.id).eq('show_id', show.id);
    if (error) setReminded(!next);
  }

  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: space.l, right: 84, top: 150, gap: space.s }} testID="discover-countdown">
      <View style={{ padding: space.l, borderRadius: 16, backgroundColor: 'rgba(1,22,39,0.72)', gap: 4 }}>
        <Text style={[textOnDark.supporting]}>{name} goes live in</Text>
        <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 40, color: color.porcelain, fontVariant: ['tabular-nums'] }} numberOfLines={1}>{countdownText(left)}</Text>
        <Text style={textOnDark.supporting}>{new Date(show.slated_at).toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</Text>
      </View>
      <Button kind="quietDark" size="medium" onPress={remind} style={{ alignSelf: 'flex-start' }}>{reminded ? 'Reminder set' : 'Remind me'}</Button>
    </View>
  );
}

const Pill = ({ children }) => (
  <View style={{ paddingHorizontal: 12, paddingVertical: 5, borderRadius: 12, backgroundColor: 'rgba(253,255,252,0.16)' }}>
    <Text style={{ fontFamily: face.regular, fontSize: 14, color: color.porcelain }}>{children}</Text>
  </View>
);

const OverAction = ({ label, onPress, children }) => (
  <FloatPressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={{ width: size.touch, height: size.touch, alignItems: 'center', justifyContent: 'center', ...glow('porcelain', { radius: 12 }) }}>
    {children}
  </FloatPressable>
);

const ColumnAction = ({ label, onPress, children }) => (
  <FloatPressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={{ width: 56, alignItems: 'center', gap: 4 }}>
    <View style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center', ...glow('porcelain', { radius: 14 }) }}>
      {children}
    </View>
    <Text style={{ fontFamily: face.regular, fontSize: 13, color: color.porcelain }}>{label}</Text>
  </FloatPressable>
);

/** "Grey shapes in the layout the real content will take." */
function FeedSkeleton() {
  return (
    <Screen dark>
      <View style={{ flex: 1, justifyContent: 'flex-end', paddingLeft: space.l, paddingRight: 84, paddingBottom: 104, gap: space.s }}>
        <Skeleton width={120} height={26} radius={999} />
        <Skeleton width="80%" height={34} />
        <Skeleton width="60%" height={22} />
        <Skeleton width="100%" height={52} radius={26} />
      </View>
    </Screen>
  );
}

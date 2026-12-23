// Watching a show.
//
// ── TWO LAYOUTS, CHOSEN BY WHERE THE SHOW PLAYS ───────────────
// FULL SCREEN, when the show is watched on Loudentify (lib/delivery.js).
// Korey, 1 Dec: "Make camera feed full screen for viewers just like for
// artist with the same chat box for artist and the necessary reaction/
// support button as agreed." It is the ViewerLive wireframe: the
// picture fills the screen; over it, the artist and Follow at the top,
// the chat on the left, Vote, Support and Share down the right, and the
// same chat box the artist has (smiley, words, paper plane) at the
// bottom. A landscape show on an upright phone is shown whole, not
// filled and cropped.
//
// FRAMED, when the show plays in YouTube's player. The rule there is
// that nothing may ever sit over the player frame (CLAUDE.md §6), so
// the actions are a column beside it, the vote bar is under it, and the
// chat is under that. The frame is 304x540 on a 390 phone, scaled here
// to the real one and never under YouTube's 200x200 minimum
// (lib/design/tokens.js playerFrame). This is the layout from before,
// unchanged, and it comes back whenever YouTube does.
//
// Four buttons on this screen used to be theatre: Follow said "Following"
// and wrote nothing, Remind me showed a toast, Support opened the website
// in a browser, and Report thanked you and dropped it. All four now do
// what they say, or say what they cannot do:
//
//   Follow    writes `follows` under row-level security, as the web does
//   Remind me writes `show_reminders`, the same way
//   Support   the Support sheet, through /api/viewer/support
//   Report    goes to site_messages via /api/site/contact with topic
//             'report' — a real place a human reads, rather than nowhere
import { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, ScrollView, TextInput, useWindowDimensions, KeyboardAvoidingView, Share as RNShare } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, router } from 'expo-router';
import {
  Screen, Sheet, Button, Badge, ErrorPanel, Skeleton, Icon,
  color, space, radius, surface, playerFrame, text, textOnDark, face, useLoadingPhase, KEYBOARD_BEHAVIOR, KEYBOARD_OFFSET, useKeyboardCover,
} from '../../src/ui';
import { api } from '../../src/api';
import { API_BASE } from '../../src/config';
import { viewerLayout, pictureFit, bubblesFor, voteButtonState } from '@loud/lib/viewerLayout.js';
import { supabase, useSession } from '../../src/session';
import { GATED_ACTIONS } from '../../src/shared';
import { Player } from '../../src/player/PlayerSource';
import { useViewMeter } from '../../src/viewMeter';
import { ShowCover } from '../../src/ShowCover';
import { report } from '../../src/report';
import { SUPPORT_AMOUNTS, SUPPORT_MESSAGE_MAX } from '@loud/lib/support.js';
import { mergeComments, newestCommentId } from '@loud/lib/chatMerge.js';
import { ChatBox, EmojiText } from '../../src/chat/ChatBox';

const POLL_SHOW_MS = 5000;
const POLL_CHAT_MS = 3000;

export default function Show() {
  const { id } = useLocalSearchParams();
  const { width, height } = useWindowDimensions();
  // The space the picture really has, measured, for the full-screen layout.
  const [box, setBox] = useState(null);
  // The vote card over the picture: opens by itself when a new vote arrives.
  const [voteOpen, setVoteOpen] = useState(false);
  const seenPrompt = useRef(null);
  const { session, accessToken } = useSession();
  const [p, setP] = useState(null);
  const [failure, setFailure] = useState(null);     // 'notfound' | 'error'
  const [comments, setComments] = useState([]);
  const [draft, setDraft] = useState('');
  const [myVote, setMyVote] = useState(null);
  const [sheet, setSheet] = useState(null);         // 'support' | 'report'
  const [toast, setToast] = useState(null);
  const [bigger, setBigger] = useState(false);
  // Korey, 2 Dec, point 10: "Need hide and show comment for viewers."
  // Put away, the messages and the typing box both go and the picture
  // is clear; the button that brings them back stays.
  const [chatHidden, setChatHidden] = useState(false);
  // How much of this screen the keyboard covers (src/ui/keyboard.js).
  const kb = useKeyboardCover();
  useEffect(() => { if (kb.cover > 0) report('keyboard', { screen: 'show', cover: kb.cover }, id); }, [kb.cover, id]);
  const playerRef = useRef(null);
  // What the player last said, so the server can be told who is watching.
  const [playerState, setPlayerState] = useState(null);
  const lastComment = useRef(0);
  const phase = useLoadingPhase(p === null && !failure);

  // The show as every viewer sees it, polled WITHOUT this viewer's
  // sign-in so the network can hand one stored answer to everyone
  // watching (lib/cachePolicy.js). What is true of this viewer alone is
  // kept from the last answer and comes from the request below.
  const load = useCallback(async () => {
    const r = await api(`/api/viewer/show/${id}`);
    if (!r.ok) { setFailure(r.status === 404 ? 'notfound' : 'error'); return; }
    setFailure(null);
    setP((prev) => ({ ...r.data, following: Boolean(prev?.following), reminded: Boolean(prev?.reminded) }));
  }, [id]);

  useEffect(() => { load(); const t = setInterval(load, POLL_SHOW_MS); return () => clearInterval(t); }, [load]);

  // This viewer's own vote, follow and reminder: asked once on arriving
  // or signing in. After that their own taps are what change them.
  const [mineLoaded, setMineLoaded] = useState(null);
  useEffect(() => {
    if (!accessToken) { setMineLoaded(null); return undefined; }
    let stop = false;
    (async () => {
      const r = await api(`/api/viewer/show/${id}/me`, { accessToken });
      if (stop || !r.ok) return;
      setMineLoaded({ following: Boolean(r.data.following), reminded: Boolean(r.data.reminded) });
      if (r.data.myVote) setMyVote(r.data.myVote.choice_index);
    })();
    return () => { stop = true; };
  }, [id, accessToken]);
  // Folded into the payload once both have arrived, whichever came first.
  const hasShow = Boolean(p);
  useEffect(() => {
    if (!mineLoaded || !hasShow) return;
    setP((x) => (x ? { ...x, following: mineLoaded.following, reminded: mineLoaded.reminded } : x));
  }, [mineLoaded, hasShow]);

  useEffect(() => {
    const poll = async () => {
      const r = await api(`/api/viewer/comments?show=${id}&after=${lastComment.current}`);
      if (r.ok && r.data.comments?.length) {
        lastComment.current = newestCommentId(lastComment.current, r.data.comments);
        setComments((c) => mergeComments(c, r.data.comments, 100));
      }
    };
    poll();
    const t = setInterval(poll, POLL_CHAT_MS);
    return () => clearInterval(t);
  }, [id]);

  const promptId = p?.prompt?.id || null;
  useEffect(() => {
    if (promptId && seenPrompt.current !== promptId) { seenPrompt.current = promptId; setVoteOpen(true); }
    if (!promptId) setVoteOpen(false);
  }, [promptId]);

  const onAir = p?.show?.derived_state === 'live';
  useViewMeter({ showId: id, userId: session?.user?.id || null, playerState: onAir ? playerState : null, playerRef });

  /** Anything a guest cannot do sends them to sign up with the reason. */
  const gate = (action, fn) => (GATED_ACTIONS.includes(action) && !session ? router.push(`/signup?trigger=${action}`) : fn());
  const positionMs = async () => (await playerRef.current?.positionMs?.()) ?? null;
  const say = (t) => { setToast(t); setTimeout(() => setToast(null), 2500); };

  async function toggleFollow() {
    const artistId = p?.show?.artist?.id || p?.show?.artist_id;
    if (!artistId) return;
    const next = !p.following;
    setP((x) => ({ ...x, following: next }));
    const sb = supabase();
    const { error } = next
      ? await sb.from('follows').upsert({ follower_id: session.user.id, artist_id: artistId }, { onConflict: 'follower_id,artist_id', ignoreDuplicates: true })
      : await sb.from('follows').delete().eq('follower_id', session.user.id).eq('artist_id', artistId);
    if (error) { setP((x) => ({ ...x, following: !next })); say('That did not save. Try again.'); }
  }

  async function toggleRemind() {
    const next = !p.reminded;
    setP((x) => ({ ...x, reminded: next }));
    const sb = supabase();
    const { error } = next
      ? await sb.from('show_reminders').insert({ user_id: session.user.id, show_id: id })
      : await sb.from('show_reminders').delete().eq('user_id', session.user.id).eq('show_id', id);
    if (error) { setP((x) => ({ ...x, reminded: !next })); say('That did not save. Try again.'); }
    else say(next ? "We'll remind you" : 'Reminder off');
  }

  if (failure === 'notfound') {
    return (
      <Screen dark>
        <View style={{ flex: 1, justifyContent: 'center', padding: space.xl }}>
          <ErrorPanel title="We could not find this show" body="It may have been cancelled." backLabel="Back to Live" onBack={() => router.replace('/live')} />
        </View>
      </Screen>
    );
  }
  if (failure && !p) {
    return (
      <Screen dark>
        <View style={{ flex: 1, justifyContent: 'center', padding: space.xl }}>
          <ErrorPanel title="We could not load this show" body="It may have ended. Try again, or go back to Discover." onRetry={load} backLabel="Back to Discover" onBack={() => router.replace('/discover')} />
        </View>
      </Screen>
    );
  }
  if (phase !== 'done' && phase !== 'slow') return <ShowSkeleton width={width} />;

  const show = p.show;
  const live = show.derived_state === 'live';
  const versus = show.performance_mode === 'versus';
  const name = versus
    ? `${show.artist?.display_name || 'Artist A'} vs ${show.artist_b?.display_name || 'Artist B'}`
    : show.artist?.display_name || show.artist_name || 'Artist';
  const prompt = p.prompt;

  // The frame: the board's 304 wide on a 390 phone, scaled, leaving the
  // 56px action column and the gutters, and never under YouTube's minimum.
  const frameW = Math.max(playerFrame.min.w, Math.min(bigger ? playerFrame.bigger.w : playerFrame.phone.w, width - 12 - 56 - 18));
  const frameH = Math.max(playerFrame.min.h, Math.round((frameW * 16) / 9));

  const vote = (i) => gate('vote', async () => {
    const r = await api('/api/viewer/vote', { method: 'POST', accessToken, body: { promptId: prompt.id, choiceIndex: i, playbackPositionMs: await positionMs() } });
    if (r.ok) setMyVote(i); else say(r.data?.error || 'That vote did not go through');
  });
  const share = () => {
    const url = `${API_BASE}/s/${id}`;
    RNShare.share({ url, message: `${show.title || name} on Loudentify: ${url}` }).catch(() => { /* the person closed the sheet */ });
  };

  // The chat box: smiley, words, paper plane (src/chat/ChatBox.js). The
  // same one in both layouts, and the same one the artist has.
  const chatBox = (
        <ChatBox
          value={draft}
          onChangeText={setDraft}
          placeholder={live ? 'Say something' : 'Say hello'}
          onFocus={() => gate('comment', () => {})}
          bottomInset={16}
          onSend={() => gate('comment', async () => {
            const body = draft.trim();
            if (!body) return;
            setDraft('');
            const r = await api('/api/viewer/comments', { method: 'POST', accessToken, body: { showId: id, body, playbackPositionMs: await positionMs() } });
            // Once each (lib/chatMerge.js): shown now, and the next
            // ask for newer messages starts after it.
            if (r.ok && r.data?.comment) {
              lastComment.current = newestCommentId(lastComment.current, r.data.comment);
              setComments((c) => mergeComments(c, r.data.comment, 100));
            } else say(r.data?.error || 'That did not send');
          })}
          onReact={(emoji) => gate('comment', async () => {
            // A reaction is stamped with where the viewer is in the show,
            // not the wall clock (docs/CLAUDE.md section 5).
            const r = await api('/api/reactions', { method: 'POST', accessToken, body: { reactions: [{ show_id: id, emoji, offset_ms: await positionMs(), room_name: show.room_name }] } });
            say(r.ok ? `${emoji} sent` : 'That reaction did not send');
          })}
        />
  );

  const sheets = (
    <>
      {sheet === 'support' ? (
        <SupportSheet
          artist={name}
          accessToken={accessToken}
          showId={id}
          positionMs={positionMs}
          onDone={(msg) => { setSheet(null); if (msg) say(msg); }}
        />
      ) : null}

      {sheet === 'report' ? (
        <ReportSheet showId={id} title={show.title} onDone={(msg) => { setSheet(null); if (msg) say(msg); }} />
      ) : null}

      {toast ? (
        <View style={{ position: 'absolute', left: space.l, right: space.l, bottom: 90, padding: space.m, borderRadius: radius.card, backgroundColor: color.porcelain }}>
          <Text style={[text.rowTitle, { textAlign: 'center' }]}>{toast}</Text>
        </View>
      ) : null}
    </>
  );

  // ── FULL SCREEN: the show watched on Loudentify ──────────────
  if (viewerLayout(show) === 'full') {
    const w = box?.w || width; const h = box?.h || height;
    const voteState = voteButtonState({ prompt, myVote });
    const notLiveLine = show.derived_state === 'ended' ? 'The show has ended' : 'The show has not started yet';
    return (
      <View style={{ flex: 1, backgroundColor: color.inkDeep }} onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })} testID="show-full">
        {/* The picture, edge to edge. */}
        <View style={FILL} accessibilityLabel="The show">
          {live ? (
            <Player ref={playerRef} show={show} width={w} height={h} fit={pictureFit(show, { width: w, height: h })} onState={setPlayerState} />
          ) : show.cover_url ? (
            // Before and after the show the screen holds its cover: the
            // artist's advert for it. A video plays round, silent until
            // the speaker is pressed.
            <ShowCover url={show.cover_url} style={FILL} soundCorner={{ left: 12, top: 112 }} />
          ) : null}
        </View>

        {/* Two scrims, so the words read over any picture. They take no touches. */}
        <LinearGradient pointerEvents="none" colors={['rgba(1,22,39,0.72)', 'rgba(1,22,39,0)']} style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 150 }} />
        <LinearGradient pointerEvents="none" colors={['rgba(1,22,39,0)', 'rgba(1,22,39,0.82)']} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 360 }} />

        {!live ? (
          <View pointerEvents="box-none" style={[FILL, { alignItems: 'center', justifyContent: 'center', padding: space.xl, gap: space.m }]}>
            <View pointerEvents="none" style={{ paddingHorizontal: 16, paddingVertical: 10, borderRadius: 16, backgroundColor: 'rgba(1,22,39,0.8)' }}>
              <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 18, color: color.porcelain, textAlign: 'center' }} testID="show-not-live">{notLiveLine}</Text>
            </View>
            {/* The show itself, to watch back, once the artist has made its recording public (23 Dec). */}
            {show.derived_state === 'ended' && p?.replay?.id ? (
              <Pressable accessibilityRole="button" onPress={() => router.push(`/recording/${p.replay.id}`)} testID="show-replay"
                style={{ minHeight: 52, paddingHorizontal: 22, borderRadius: 26, backgroundColor: color.teal, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 17, color: color.ink }}>Watch the recording</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {/* Everything over the picture. It makes room for the keyboard by
            exactly what the keyboard covers, so the typing box sits on
            top of it on every phone (point 8). */}
        <View ref={kb.ref} onLayout={kb.onLayout} style={{ flex: 1, paddingBottom: kb.cover }} pointerEvents="box-none">
          {/* Who is on, and Follow. */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 52, paddingHorizontal: 12 }}>
            <Pressable accessibilityRole="button" accessibilityLabel="Leave show" onPress={() => router.back()} testID="show-leave" style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(1,22,39,0.6)', borderWidth: 1, borderColor: 'rgba(253,255,252,0.5)' }}>
              <Icon.Back size={22} color={color.porcelain} />
            </Pressable>
            <Pressable style={{ flex: 1, gap: 2 }} accessibilityRole="button" accessibilityLabel={`${name}, open their page`} onPress={() => show.artist?.username && router.push(`/artist/${show.artist.username}`)}>
              <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 19, color: color.porcelain }} numberOfLines={1}>{name}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                {live ? <Badge kind="live" /> : <Badge kind="soon" />}
                <Text style={{ fontFamily: face.regular, fontSize: 15, color: color.porcelain }} testID="show-watching">{p.viewers} watching</Text>
              </View>
            </Pressable>
            {!versus ? (
              <Button kind={p.following ? 'quietDark' : 'main'} size="medium" onPress={() => gate('follow', toggleFollow)} testID="follow">
                {p.following ? 'Following' : 'Follow'}
              </Button>
            ) : null}
          </View>

          <View style={{ flex: 1 }} pointerEvents="none" />

          {/* The open vote, over the picture until it is answered or put away. */}
          {prompt && voteOpen ? (
            <View style={{ marginHorizontal: 12, marginBottom: 10, padding: 12, borderRadius: 16, backgroundColor: 'rgba(1,22,39,0.9)', gap: 10 }} testID="vote-card">
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontFamily: face.bold, fontSize: 12, fontWeight: '700', letterSpacing: 1, color: color.teal }}>{(prompt.options || []).length ? 'VOTE OPEN' : 'FROM THE ARTIST'}</Text>
                  <Text style={[textOnDark.rowTitle, { fontSize: 17 }]}>{prompt.body}</Text>
                </View>
                <Pressable accessibilityRole="button" accessibilityLabel="Put the vote away" onPress={() => setVoteOpen(false)} testID="vote-close" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon.Close size={20} color={color.porcelain} />
                </Pressable>
              </View>
              {(prompt.options || []).length ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {(prompt.options || []).slice(0, 4).map((o, i) => (
                    <Button key={i} kind={myVote === i ? 'main' : 'quietDark'} size="medium" onPress={() => vote(i)} testID={`vote-${i}`}>
                      {typeof o === 'string' ? o : o.label}
                    </Button>
                  ))}
                </View>
              ) : null}
            </View>
          ) : null}

          {/* The room talking on the left, the buttons down the right. */}
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 12, paddingHorizontal: 12 }} pointerEvents="box-none">
            <View style={{ flex: 1, gap: 8 }} pointerEvents="none" testID="show-chat">
              {(chatHidden ? [] : bubblesFor(comments)).map((c) => (
                <View key={c.id} style={{ alignSelf: 'flex-start', maxWidth: '100%', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, backgroundColor: 'rgba(1,22,39,0.8)' }}>
                  <Text style={{ fontFamily: face.regular, fontSize: 16, color: color.porcelain }}>
                    <Text style={{ fontFamily: face.bold, fontWeight: '700' }}>{c.author} </Text>
                    <EmojiText>{c.body}</EmojiText>
                  </Text>
                </View>
              ))}
            </View>
            {/* While the keyboard is up the buttons step aside: there is
                not room for them and the typing box on a small phone. */}
            {kb.cover > 0 ? null : (
            <View style={{ width: 60, gap: 10 }}>
              <ColumnButton label="Vote" dot={voteState === 'waiting'} onPress={() => (prompt ? setVoteOpen((v) => !v) : say('No vote is open right now'))} testID="show-vote">
                <Icon.Check size={24} color={color.porcelain} />
              </ColumnButton>
              {live ? (
                <ColumnButton label="Support" strong onPress={() => gate('support', () => setSheet('support'))} testID="show-support">
                  <Icon.Coin size={24} color={color.ink} />
                </ColumnButton>
              ) : (
                <ColumnButton label={p.reminded ? 'Reminding' : 'Remind'} strong onPress={() => gate('remind', toggleRemind)} testID="show-remind">
                  <Icon.Bell size={24} color={color.ink} />
                </ColumnButton>
              )}
              <ColumnButton label="Share" onPress={share} testID="show-share">
                <Icon.Share size={24} color={color.porcelain} />
              </ColumnButton>
              <ColumnButton label="Report" onPress={() => setSheet('report')} testID="show-report">
                <Icon.Flag size={22} color={color.porcelain} />
              </ColumnButton>
              <ColumnButton label={chatHidden ? 'Show chat' : 'Hide chat'} selected={chatHidden} onPress={() => setChatHidden((v) => !v)} testID="show-chat-toggle">
                <Icon.Chat size={22} color={color.porcelain} />
              </ColumnButton>
            </View>
            )}
          </View>

          {chatHidden ? <View style={{ height: 16 }} /> : chatBox}
        </View>

        {sheets}
      </View>
    );
  }

  // ── FRAMED: the show in YouTube's player, nothing over the frame ──
  return (
    <Screen dark>
      <KeyboardAvoidingView behavior={KEYBOARD_BEHAVIOR} keyboardVerticalOffset={KEYBOARD_OFFSET} style={{ flex: 1 }}>
        {/* Header */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingTop: 52, paddingHorizontal: space.m }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Leave show" onPress={() => router.back()} style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(1,22,39,0.5)' }}>
            <Icon.Back size={22} color={color.porcelain} />
          </Pressable>
          <Pressable style={{ flex: 1 }} accessibilityRole="button" onPress={() => show.artist?.username && router.push(`/artist/${show.artist.username}`)}>
            <Text style={[textOnDark.rowTitle, { fontSize: 19 }]} numberOfLines={1}>{name}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
              {live ? <Badge kind="live" /> : <Badge kind="soon" />}
              <Text style={{ fontFamily: face.regular, fontSize: 14, color: color.porcelain }}>{p.viewers} watching</Text>
            </View>
          </Pressable>
          {!versus ? (
            <Button kind={p.following ? 'quietDark' : 'main'} size="small" onPress={() => gate('follow', toggleFollow)} testID="follow">
              {p.following ? 'Following' : 'Follow'}
            </Button>
          ) : null}
        </View>

        {/* The player, with the actions beside it. Nothing over the frame. */}
        <View style={{ flexDirection: 'row', paddingHorizontal: space.m, marginTop: space.sm, gap: 6 }}>
          <View accessibilityLabel="The show" style={{ width: frameW, height: frameH, borderWidth: 1, borderColor: 'rgba(253,255,252,0.28)', backgroundColor: color.inkDeep }}>
            {live ? (
              <Player ref={playerRef} show={show} width={frameW} height={frameH} onState={setPlayerState} />
            ) : show.cover_url ? (
              // Before and after the show the frame holds its cover: the
              // artist's advert for it. A video plays round, silent until
              // the speaker is pressed.
              <View style={{ flex: 1 }}>
                <ShowCover url={show.cover_url} style={{ flex: 1 }} />
                <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, paddingHorizontal: 10, paddingVertical: 8, backgroundColor: 'rgba(1,22,39,0.6)' }}>
                  <Text style={{ fontFamily: face.regular, fontSize: 14, color: color.porcelain, textAlign: 'center' }}>
                    {show.derived_state === 'ended' ? 'The show has ended' : 'The show has not started yet'}
                  </Text>
                </View>
              </View>
            ) : (
              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.l }}>
                <Text style={{ fontFamily: face.regular, fontSize: 16, color: 'rgba(253,255,252,0.7)', textAlign: 'center' }}>
                  {show.derived_state === 'ended' ? 'The show has ended' : 'The show has not started yet'}
                </Text>
              </View>
            )}
          </View>

          <View style={{ width: 56, alignItems: 'center', gap: space.m }}>
            {live ? (
              <SideAction label="Support" onPress={() => gate('support', () => setSheet('support'))}>
                <Icon.Coin size={22} color={color.ink} />
              </SideAction>
            ) : (
              <SideAction label={p.reminded ? 'Reminding' : 'Remind me'} onPress={() => gate('remind', toggleRemind)} tint={color.orange}>
                <Icon.Bell size={22} color={color.ink} />
              </SideAction>
            )}
            <SideAction label="Share" onPress={share} quiet><Icon.Share size={22} color={color.porcelain} /></SideAction>
            <SideAction label="Bigger" onPress={() => setBigger((b) => !b)} quiet><Icon.Expand size={22} color={color.porcelain} /></SideAction>
            <SideAction label="Report" onPress={() => setSheet('report')} quiet><Icon.Flag size={22} color={color.porcelain} /></SideAction>
          </View>
        </View>

        {/* The open vote */}
        {prompt ? (
          <View style={{ marginHorizontal: space.m, marginTop: space.sm, minHeight: 56, paddingLeft: 14, paddingRight: 6, paddingVertical: 6, borderRadius: radius.card, backgroundColor: 'rgba(1,22,39,0.82)', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.s }}>
            <View style={{ flexGrow: 1, flexBasis: 140 }}>
              <Text style={{ fontFamily: face.bold, fontSize: 12, fontWeight: '700', letterSpacing: 1, color: color.teal }}>VOTE OPEN</Text>
              <Text style={[textOnDark.rowTitle, { fontSize: 16 }]} numberOfLines={2}>{prompt.body}</Text>
            </View>
            {(prompt.options || []).slice(0, 4).map((o, i) => (
              <Button
                key={i}
                kind={myVote === i ? 'main' : 'quietDark'}
                size="medium"
                onPress={() => vote(i)}
              >
                {typeof o === 'string' ? o : o.label}
              </Button>
            ))}
          </View>
        ) : null}

        {/* Chat */}
        <ScrollView style={{ flex: 1, marginHorizontal: space.m, marginTop: 6 }} contentContainerStyle={{ flexGrow: 1, justifyContent: 'flex-end', gap: 6 }}>
          {comments.slice(-30).map((c) => (
            <Text key={c.id} style={{ fontFamily: face.regular, fontSize: 16, color: color.porcelain }}>
              <Text style={{ fontFamily: face.bold, fontWeight: '700', color: color.orange }}>{c.author} </Text>
              <EmojiText>{c.body}</EmojiText>
            </Text>
          ))}
        </ScrollView>

        {chatBox}
      </KeyboardAvoidingView>

      {sheets}
    </Screen>
  );
}

/** SupportSheet.dc.html — 10/25/50/100 tokens with an optional message. */
function SupportSheet({ artist, accessToken, showId, positionMs, onDone }) {
  const [amount, setAmount] = useState(SUPPORT_AMOUNTS[1] ?? 25);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  async function send() {
    setBusy(true); setErr(null);
    const r = await api('/api/viewer/support', {
      method: 'POST', accessToken,
      body: { showId, tokens: amount, message: message.trim() || null, playbackPositionMs: await positionMs(), clientKey: `${showId}-${Date.now()}` },
    });
    setBusy(false);
    if (!r.ok) { setErr(r.data?.error || 'That did not go through. Nothing was taken.'); return; }
    onDone(`Sent ${amount} tokens`);
  }

  return (
    <Sheet label="Support" onDismiss={() => onDone(null)}>
      <Text style={text.sectionHeading}>Support {artist}</Text>
      <Text style={text.supporting}>Tokens go to the artist, minus our share. They see your message on screen.</Text>
      <View style={{ flexDirection: 'row', gap: space.s }}>
        {SUPPORT_AMOUNTS.map((a) => (
          <Button key={a} kind={amount === a ? 'main' : 'quiet'} size="medium" style={{ flex: 1 }} onPress={() => setAmount(a)}>{String(a)}</Button>
        ))}
      </View>
      <TextInput
        value={message}
        onChangeText={(t) => setMessage(t.slice(0, SUPPORT_MESSAGE_MAX))}
        placeholder="Say something (optional)"
        placeholderTextColor={surface.placeholderOnLight}
        accessibilityLabel="Your message"
        style={{ height: 48, borderRadius: radius.field, paddingHorizontal: 14, backgroundColor: surface.quiet, fontFamily: face.regular, fontSize: 17, color: color.ink }}
      />
      {err ? <Text style={{ fontFamily: face.regular, fontSize: 15, color: color.red }}>{err}</Text> : null}
      <Button kind="main" busy={busy} onPress={send} testID="send-support">Send {amount} tokens</Button>
    </Sheet>
  );
}

/**
 * Report. The board draws the button and there is no moderation table, so
 * rather than a toast that throws the report away this writes to
 * site_messages through /api/site/contact with topic 'report' — somewhere
 * a person actually reads. It says that plainly rather than implying a
 * moderation queue that does not exist.
 */
function ReportSheet({ showId, title, onDone }) {
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  async function send() {
    const body = why.trim();
    if (!body) { setErr('Tell us what is wrong, in a line or two.'); return; }
    setBusy(true); setErr(null);
    const r = await api('/api/site/contact', {
      method: 'POST',
      body: { topic: 'report', message: `Show ${showId} (${title || 'untitled'}): ${body}`, name: 'App report', email: 'report@loudentify.app' },
    });
    setBusy(false);
    if (!r.ok) { setErr('That did not send. Try again in a moment.'); return; }
    onDone('Thank you. Someone will look at it.');
  }

  return (
    <Sheet label="Report this show" onDismiss={() => onDone(null)}>
      <Text style={text.sectionHeading}>Report this show</Text>
      <Text style={text.supporting}>This goes to the Loudentify team, who read every one. It does not stop the show.</Text>
      <TextInput
        value={why}
        onChangeText={setWhy}
        placeholder="What is wrong?"
        placeholderTextColor={surface.placeholderOnLight}
        accessibilityLabel="What is wrong"
        multiline
        style={{ minHeight: 96, borderRadius: radius.field, padding: 14, backgroundColor: surface.quiet, fontFamily: face.regular, fontSize: 17, color: color.ink, textAlignVertical: 'top' }}
      />
      {err ? <Text style={{ fontFamily: face.regular, fontSize: 15, color: color.red }}>{err}</Text> : null}
      <Button kind="strong" busy={busy} onPress={send} testID="send-report">Send the report</Button>
    </Sheet>
  );
}

const FILL = { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 };

/** One of the buttons down the right of the full-screen show: an icon with a short word under it. */
function ColumnButton({ label, onPress, children, strong = false, dot = false, selected = undefined, testID }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={selected === undefined ? undefined : { selected }}
      accessibilityLabel={dot ? `${label}, a vote is waiting for you` : label}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => ({ height: 60, borderRadius: 16, alignItems: 'center', justifyContent: 'center', gap: 3, backgroundColor: strong ? color.orange : 'rgba(1,22,39,0.7)', opacity: pressed ? 0.8 : 1 })}
    >
      {children}
      <Text style={{ fontFamily: strong ? face.bold : face.regular, fontWeight: strong ? '700' : '400', fontSize: 13, color: strong ? color.ink : color.porcelain }} numberOfLines={1}>{label}</Text>
      {dot ? <View style={{ position: 'absolute', right: 8, top: 8, width: 10, height: 10, borderRadius: 5, backgroundColor: color.teal }} /> : null}
    </Pressable>
  );
}

function SideAction({ label, onPress, children, quiet = false, tint = null }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={{ width: 56, alignItems: 'center', gap: 3 }}>
      <View style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: quiet ? 'rgba(1,22,39,0.55)' : (tint || color.teal) }}>
        {children}
      </View>
      <Text style={{ fontFamily: face.bold, fontSize: 12, fontWeight: '700', color: color.porcelain }} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

function ShowSkeleton({ width }) {
  const w = Math.min(playerFrame.phone.w, width - 12 - 56 - 18);
  return (
    <Screen dark>
      <View style={{ paddingTop: 52, paddingHorizontal: space.m, gap: space.s }}>
        <Skeleton width="70%" height={24} />
        <View style={{ flexDirection: 'row', gap: 6 }}>
          <Skeleton width={w} height={Math.round((w * 16) / 9)} radius={0} />
          <View style={{ gap: space.m }}>
            {[0, 1, 2, 3].map((i) => <Skeleton key={i} width={44} height={44} radius={22} />)}
          </View>
        </View>
      </View>
    </Screen>
  );
}

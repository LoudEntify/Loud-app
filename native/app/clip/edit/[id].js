// Share: trim it, name it, save it as a clip, send it.
//
// Korey, 2 Jan 2027: "When artist taps share, it should pop up an edit
// page where they can trim or edit the clip, save what they have edited as
// clips and then share."
//
// The id is a recording (to cut from) or, with ?kind=clip, a clip already
// saved (to send again or remove). The cut itself is made by the server
// (POST /api/clips); sharing the video downloads that file and hands it to
// the phone's share sheet, so it can go to any app as a real video.
import { useCallback, useEffect, useRef, useState } from 'react';
import { View, ScrollView, PanResponder, Pressable, Share as RNShare } from 'react-native';
import { useLocalSearchParams, router } from 'expo-router';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Screen, Card, Button, Chip, Field, ErrorPanel, Skeleton, IconButton, Icon, FloatRow, Text, color, space, text, face } from '../../../src/ui';
import { api } from '../../../src/api';
import { supabase, useSession } from '../../../src/session';
import { API_BASE } from '../../../src/config';
import { goBack } from '../../../src/nav';
import { MIN_CLIP_MS, MAX_CLIP_MS, didNotSave } from '@loud/lib/clips.js';

let useVideoPlayer = null;
let VideoView = null;
try { ({ useVideoPlayer, VideoView } = require('expo-video')); } catch { /* a build without the video player */ }

const clock = (ms) => {
  const s = Math.max(0, ms) / 1000;
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
};

export default function ClipEditor() {
  const { id, kind } = useLocalSearchParams();
  const { session, accessToken, loading } = useSession();
  const saved = kind === 'clip';
  const [source, setSource] = useState(null);      // the recording row
  const [clip, setClip] = useState(null);          // the saved clip
  const [url, setUrl] = useState(null);
  const [failure, setFailure] = useState(null);

  const load = useCallback(async () => {
    setFailure(null);
    const sb = supabase();
    if (saved) {
      const { data } = await sb.from('clips').select('id, title, start_ms, end_ms, visibility, artist_id, recording_id').eq('id', id).maybeSingle();
      if (!data) { setFailure('We could not find that clip.'); return; }
      setClip(data);
      const r = await api(`/api/clips/${id}/url`, { accessToken });
      if (r.ok) setUrl(r.data.url); else setFailure(r.data?.error || 'This clip would not load.');
      return;
    }
    const { data } = await sb.from('recordings').select('id, title, duration_ms, size_bytes, ended_reason, artist_id').eq('id', id).maybeSingle();
    if (!data || data.artist_id !== session?.user?.id) { setFailure('Only the artist can cut clips from this show.'); return; }
    if (didNotSave(data)) { setFailure('This recording did not save, so there is nothing to cut.'); return; }
    setSource(data);
    const r = await api(`/api/recordings/${id}/url?purpose=play`, { accessToken });
    if (r.ok) setUrl(r.data.url); else setFailure('This recording would not load. Check your connection and try again.');
  }, [id, saved, accessToken, session?.user?.id]);

  useEffect(() => { if (!loading) load(); }, [loading, load]);

  return (
    <Screen>
      <View style={{ paddingTop: 52, paddingHorizontal: space.screenEdge, flexDirection: 'row', alignItems: 'center', gap: space.m }}>
        <IconButton label="Back" onPress={() => goBack('/profile')}><Icon.Back size={22} color={color.ink} /></IconButton>
        <Text style={[text.screenTitle, { flex: 1, fontSize: 28 }]} numberOfLines={1}>{clip ? clip.title : 'New clip'}</Text>
      </View>

      {failure ? (
        <View style={{ padding: space.screenEdge }}><ErrorPanel title={failure} body="" onRetry={load} backLabel="Back" onBack={() => goBack('/profile')} /></View>
      ) : !url || !VideoView ? (
        <View style={{ padding: space.screenEdge, gap: space.l }}>
          {!VideoView ? <ErrorPanel title="Update the app to make clips" body="This version cannot play video." /> : <><Skeleton width="100%" height={320} radius={16} /><Skeleton width="100%" height={52} radius={14} /></>}
        </View>
      ) : clip ? (
        <Saved clip={clip} url={url} accessToken={accessToken} onChange={setClip} />
      ) : (
        <Editor source={source} url={url} accessToken={accessToken} onSaved={(c) => router.replace(`/clip/edit/${c.id}?kind=clip`)} />
      )}
    </Screen>
  );
}

/** The video, going round the chosen stretch. */
function Preview({ url, start, end, sound, seekRef }) {
  const player = useVideoPlayer(url, (p) => { p.timeUpdateEventInterval = 0.1; p.loop = true; p.play(); });
  const range = useRef({ start, end });
  range.current = { start, end };

  useEffect(() => { try { player.muted = !sound; } catch { /* gone */ } }, [player, sound]);
  useEffect(() => {
    if (seekRef) seekRef.current = (ms) => { try { player.currentTime = ms / 1000; player.play(); } catch { /* gone */ } };
    let sub = null;
    try {
      sub = player.addListener('timeUpdate', (e) => {
        const at = (e?.currentTime || 0) * 1000;
        const { start: a, end: b } = range.current;
        if (b != null && (at >= b || at < a - 750)) player.currentTime = a / 1000;
      });
    } catch { /* an older player */ }
    return () => { try { sub?.remove(); } catch { /* gone */ } };
  }, [player, seekRef]);

  return (
    <View style={{ height: 360, borderRadius: 16, overflow: 'hidden', backgroundColor: color.inkDeep }}>
      <VideoView player={player} style={{ flex: 1 }} contentFit="contain" nativeControls={false} surfaceType="textureView" />
    </View>
  );
}

/** A bar with a handle at each end of the stretch. */
function TrimBar({ duration, start, end, onChange }) {
  const width = useRef(1);
  const state = useRef({});
  state.current = { duration, start, end, onChange };
  const drag = (which) => {
    let from = 0;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => { from = state.current[which]; },
      onPanResponderMove: (_, g) => {
        const s = state.current;
        s.onChange(which, from + (g.dx / width.current) * s.duration);
      },
    });
  };
  const left = useRef(drag('start')).current;
  const right = useRef(drag('end')).current;
  const pct = (ms) => `${(ms / duration) * 100}%`;
  const handle = (at, responder, label) => (
    <View {...responder.panHandlers} accessible accessibilityRole="adjustable" accessibilityLabel={label} style={{ position: 'absolute', left: pct(at), marginLeft: -22, width: 44, height: 56, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: 12, height: 48, borderRadius: 6, backgroundColor: color.ink, borderWidth: 2, borderColor: color.teal }} />
    </View>
  );
  return (
    <View style={{ paddingHorizontal: 22 }}>
      <View onLayout={(e) => { width.current = e.nativeEvent.layout.width || 1; }} style={{ height: 56, justifyContent: 'center' }}>
        <View style={{ height: 10, borderRadius: 5, backgroundColor: 'rgba(1,22,39,0.15)' }} />
        <View style={{ position: 'absolute', left: pct(start), width: pct(end - start), height: 16, borderRadius: 8, backgroundColor: color.teal }} />
        {handle(start, left, 'Where the clip starts')}
        {handle(end, right, 'Where the clip ends')}
      </View>
    </View>
  );
}

function Editor({ source, url, accessToken, onSaved }) {
  const duration = source.duration_ms || MAX_CLIP_MS;
  const [range, setRange] = useState({ start: 0, end: Math.min(30000, duration) });
  const [title, setTitle] = useState('');
  const [sound, setSound] = useState(true);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const seek = useRef(null);

  // One end moves; the other is pushed along to keep between 1 and 90 seconds.
  const move = (which, value) => {
    setRange((r) => {
      let { start, end } = r;
      if (which === 'start') {
        start = Math.min(Math.max(0, value), duration - MIN_CLIP_MS);
        end = Math.min(Math.max(end, start + MIN_CLIP_MS), start + MAX_CLIP_MS, duration);
      } else {
        end = Math.max(Math.min(duration, value), MIN_CLIP_MS);
        start = Math.max(Math.min(start, end - MIN_CLIP_MS), end - MAX_CLIP_MS, 0);
      }
      seek.current?.(which === 'start' ? start : Math.max(start, end - 2000));
      return { start: Math.round(start), end: Math.round(end) };
    });
  };

  async function save() {
    setBusy(true);
    setProblem(null);
    const r = await api('/api/clips', { method: 'POST', accessToken, timeoutMs: 60000, body: { recordingId: source.id, startMs: range.start, endMs: range.end, title, sound, visibility: open ? 'public' : 'private' } });
    setBusy(false);
    if (!r.ok) { setProblem(r.data?.error || 'We could not save that clip. Try again.'); return; }
    onSaved(r.data.clip);
  }

  const Nudge = ({ which, by, label }) => (
    <Chip onPress={() => move(which, range[which] + by)} accessibilityLabel={`${which === 'start' ? 'Start' : 'End'} ${label}`}>{label}</Chip>
  );

  return (
    <ScrollView contentContainerStyle={{ padding: space.screenEdge, paddingBottom: 80, gap: space.l }} keyboardShouldPersistTaps="handled">
      <Preview url={url} start={range.start} end={range.end} sound={sound} seekRef={seek} />
      <View style={{ gap: space.s }}>
        <Text style={text.rowTitle}>{clock(range.end - range.start)} chosen · 90 seconds at most</Text>
        <TrimBar duration={duration} start={range.start} end={range.end} onChange={move} />
        {['start', 'end'].map((which) => (
          <View key={which} style={{ gap: 4 }}>
            <Text style={text.supporting}>{which === 'start' ? 'Starts' : 'Ends'} at {clock(range[which])}</Text>
            <FloatRow>
              <Nudge which={which} by={-10000} label="−10s" />
              <Nudge which={which} by={-1000} label="−1s" />
              <Nudge which={which} by={1000} label="+1s" />
              <Nudge which={which} by={10000} label="+10s" />
            </FloatRow>
          </View>
        ))}
      </View>
      <Field label="Name" value={title} onChangeText={setTitle} placeholder="Say what this moment is" testID="clip-title" />
      <FloatRow>
        <Chip selected={sound} onPress={() => setSound(!sound)}>{sound ? 'Sound on' : 'Sound off'}</Chip>
        <Chip selected={open} onPress={() => setOpen(!open)}>{open ? 'Anyone can watch' : 'Only me'}</Chip>
      </FloatRow>
      {problem ? <Text style={[text.body, { color: color.ink }]} accessibilityLiveRegion="polite">{problem}</Text> : null}
      <Button kind="main" onPress={save} busy={busy} disabled={busy || !title.trim()} testID="save-clip">{busy ? 'Cutting your clip' : 'Save clip'}</Button>
    </ScrollView>
  );
}

function Saved({ clip, url, accessToken, onChange }) {
  const { session } = useSession();
  const mine = session?.user?.id === clip.artist_id;
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [problem, setProblem] = useState(null);
  const open = clip.visibility === 'public';
  const link = `${API_BASE}/clip/${clip.id}`;

  async function shareVideo() {
    setBusy(true);
    setProblem(null);
    try {
      const to = new File(Paths.cache, `loudentify-${clip.id}.mp4`);
      if (to.exists) to.delete();
      const file = await File.downloadFileAsync(url, to);
      await Sharing.shareAsync(file.uri, { mimeType: 'video/mp4', dialogTitle: clip.title });
    } catch {
      setProblem('We could not prepare the video. Check your connection and try again.');
    }
    setBusy(false);
  }

  async function setOpen(next) {
    onChange({ ...clip, visibility: next });
    const { error } = await supabase().from('clips').update({ visibility: next }).eq('id', clip.id);
    if (error) { onChange(clip); setProblem('That did not save. Try again.'); }
  }

  async function remove() {
    if (!sure) { setSure(true); return; }
    const r = await api(`/api/clips/${clip.id}`, { method: 'DELETE', accessToken });
    if (r.ok) router.replace('/profile'); else setProblem('That did not delete. Try again.');
  }

  return (
    <ScrollView contentContainerStyle={{ padding: space.screenEdge, paddingBottom: 80, gap: space.l }}>
      <Preview url={url} start={0} end={null} sound />
      <Text style={text.supporting}>{clock(clip.end_ms - clip.start_ms)} · {open ? 'Anyone can watch it' : 'Only you can see it'}</Text>
      <Button kind="main" onPress={shareVideo} busy={busy} disabled={busy} icon={<Icon.Share size={20} color={color.ink} />} testID="share-video">Share the video</Button>
      {open ? (
        <Button kind="quiet" size="medium" onPress={() => RNShare.share({ url: link, message: link }).catch(() => {})}>Share a link</Button>
      ) : null}
      {mine ? (
        <Card style={{ gap: space.m }}>
          <Pressable accessibilityRole="switch" accessibilityState={{ checked: open }} onPress={() => setOpen(open ? 'private' : 'public')} style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 17, color: color.ink }}>{open ? 'Hide it from everyone else' : 'Show it on my page and Discover'}</Text>
          </Pressable>
          <Button kind="quiet" size="medium" onPress={remove}>{sure ? 'Tap again to delete for good' : 'Delete this clip'}</Button>
        </Card>
      ) : null}
      {problem ? <Text style={text.body} accessibilityLiveRegion="polite">{problem}</Text> : null}
    </ScrollView>
  );
}

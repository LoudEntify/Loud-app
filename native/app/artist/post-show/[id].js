// PostShow.dc.html — "Show ended. Thank you for performing. Here is how
// it went."
//
// This screen was never reachable from the phone: ending a show dropped
// the artist back on their profile, so the four numbers the show just
// produced went unseen and the recording's visibility was never asked
// about. The console's press-and-hold now lands here.
//
// The numbers come back from the end route itself (`insights`), which is
// why they can be shown immediately; a reopen reads them from
// /api/artist/insights instead. Visibility writes to `recordings` under
// row-level security, the same way the web screen does it — there is no
// route for it, and inventing one for a single toggle is not worth the
// surface.
import { useCallback, useEffect, useState } from 'react';
import { View, ScrollView, Pressable } from 'react-native';
import { Text } from '../../../src/ui/Text';
import { useLocalSearchParams, router } from 'expo-router';
import {
  Screen, Card, Button, Chip, ErrorPanel, Skeleton, Icon,
  color, space, radius, text, face, useLoadingPhase,
} from '../../../src/ui';
import { api } from '../../../src/api';
import { supabase, useSession } from '../../../src/session';
import { formatDuration } from '@loud/lib/insights.js';
import { RECORDING_POLL_MS, RECORDING_POLL_FOR_MS, recordingLine } from '@loud/lib/pipeline/recordingWords.js';
import { FloatPressable, glow } from '../../../src/ui/Float';

const VISIBILITY = [
  { key: 'public', label: 'Public' },
  { key: 'unlisted', label: 'Unlisted' },
  { key: 'private', label: 'Private' },
];

export default function PostShow() {
  const { id } = useLocalSearchParams();
  const { accessToken, loading } = useSession();
  const [insights, setInsights] = useState(null);
  const [recording, setRecording] = useState(null);
  const [visibility, setVisibility] = useState('public');
  const [failed, setFailed] = useState(false);
  // Why was the broadcast black? Answered from what the RECORDER logged
  // (@loud/lib/broadcastDiagnosis.js), so an artist is told which half
  // of the system to stop suspecting rather than being asked to watch
  // their phone and a YouTube page at the same moment while performing.
  const [diagnosis, setDiagnosis] = useState(null);
  const [diagnosisOpen, setDiagnosisOpen] = useState(false);
  const phase = useLoadingPhase(insights === null && !failed);

  const load = useCallback(async () => {
    if (!accessToken || !id) return;
    setFailed(false);
    const r = await api(`/api/artist/insights?show=${id}`, { accessToken });
    if (!r.ok) { setFailed(true); return; }
    setInsights(r.data?.shows?.[0] || {});
  }, [accessToken, id]);

  // The recording (23 Dec): with the real recorder the file reaches
  // storage a while after End show, so the server is asked every few
  // seconds until it is ready, failed or was never made
  // (/api/artist/shows/:id/recording, @loud/lib/pipeline/showRecording.js).
  // This screen used to read the table once and say "still being
  // written" for ever.
  const [recordingState, setRecordingState] = useState({ state: 'finalising', line: 'Checking the recording.' });
  useEffect(() => {
    if (!accessToken || !id) return undefined;
    let stop = false; let timer = null; let misses = 0; let shown = false;
    const began = Date.now();
    async function ask() {
      const r = await api(`/api/artist/shows/${id}/recording`, { accessToken });
      if (stop) return;
      if (r.ok && r.data?.state) {
        setRecordingState(r.data);
        if (r.data.state === 'ready' && r.data.recording) {
          // Once: a later answer must not undo a choice made on this screen in the meantime.
          if (!shown) { shown = true; setRecording(r.data.recording); setVisibility(r.data.recording.visibility || 'private'); }
          if (!r.data.pending) return;
        }
        else if (r.data.state !== 'finalising' && !r.data.pending) return;
        // `pending`: the answer is final, and a camera's own file is still uploading. Asking again is what writes its row.
      } else { misses += 1; }
      if (Date.now() - began < RECORDING_POLL_FOR_MS && misses < 6) timer = setTimeout(ask, RECORDING_POLL_MS);
      else setRecordingState((s) => (s.state === 'finalising' ? { ...s, line: recordingLine('finalising', { waitedMs: RECORDING_POLL_FOR_MS }) } : s));
    }
    ask();
    return () => { stop = true; if (timer) clearTimeout(timer); };
  }, [accessToken, id]);

  // Only on request: after a show that worked, this is noise.
  const openDiagnosis = useCallback(async () => {
    setDiagnosisOpen(true);
    if (diagnosis) return;
    const r = await api(`/api/artist/shows/${id}/diagnosis`, { accessToken });
    setDiagnosis(r.ok ? r.data?.diagnosis : {
      line: 'We could not read the logs for this show.',
      meaning: 'That is a fault in reading them, not a finding about your kit.',
      next: '',
    });
  }, [accessToken, id, diagnosis]);

  useEffect(() => { if (!loading) load(); }, [loading, load]);

  async function setShown(next) {
    const was = visibility;
    setVisibility(next);                       // answer the tap at once
    if (!recording?.id) return;
    const { error } = await supabase().from('recordings').update({ visibility: next }).eq('id', recording.id);
    if (error) setVisibility(was);             // and put it back if it did not take
  }

  if (phase !== 'done' && phase !== 'slow') {
    return (
      <Screen>
        <View style={{ padding: space.screenEdge, paddingTop: 56, gap: space.l }}>
          <Skeleton width={180} height={36} />
          <Skeleton width="100%" height={140} radius={16} />
          <Skeleton width="100%" height={120} radius={16} />
        </View>
      </Screen>
    );
  }

  const stats = [
    { label: 'Peak viewers', value: insights?.peak_viewers ?? 0 },
    { label: 'Watch time', value: formatDuration(insights?.watch_time_ms || 0) },
    { label: 'Votes cast', value: insights?.votes_cast ?? 0 },
    { label: 'Tokens received', value: insights?.tokens_received ?? 0 },
  ];

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ padding: space.screenEdge, paddingTop: 56, paddingBottom: 40, gap: space.l }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: 1 }} />
          <FloatPressable accessibilityRole="button" accessibilityLabel="Close" onPress={() => router.replace('/profile')} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', ...glow('ink', { radius: 12 }) }}>
            <Icon.Close size={22} color={color.ink} />
          </FloatPressable>
        </View>

        <View style={{ gap: 4 }}>
          <Text style={text.screenTitle}>Show ended</Text>
          <Text style={text.body}>Thank you for performing. Here is how it went.</Text>
        </View>

        {failed ? <ErrorPanel title="We could not load your numbers" body="The show ended properly; this is only the summary." onRetry={load} /> : null}

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
          {stats.map((s) => (
            <Card key={s.label} style={{ width: '48%', gap: 2 }}>
              <Text style={text.supporting}>{s.label}</Text>
              <Text style={{ fontFamily: face.bold, fontSize: 28, fontWeight: '700', color: color.ink }}>{s.value}</Text>
            </Card>
          ))}
        </View>

        {recording ? (
          <Card style={{ gap: space.m }}>
            <View style={{ gap: 2 }}>
              <Text style={text.rowTitle}>Recording ready</Text>
              <Text style={text.supporting}>{formatDuration(recording.duration_ms || 0)}</Text>
            </View>
            <Button onPress={() => router.push(`/recording/${recording.id}`)} testID="recording-watch">Watch it back</Button>
            <Text style={text.supporting}>Who can see it</Text>
            <View accessibilityRole="radiogroup" accessibilityLabel="Who can see the recording" style={{ flexDirection: 'row', gap: space.sm }}>
              {VISIBILITY.map((v) => (
                <Chip key={v.key} selected={visibility === v.key} onPress={() => setShown(v.key)} style={{ flex: 1 }}>{v.label}</Chip>
              ))}
            </View>
          </Card>
        ) : (
          <Card>
            <Text style={text.supporting} testID="recording-line" accessibilityLiveRegion="polite">{recordingState.line || recordingLine(recordingState.state, { reason: recordingState.reason })}</Text>
          </Card>
        )}

        {/* The black-broadcast question, answered from the recorder's
            own logs rather than from what anyone was watching. */}
        <Card style={{ gap: space.s }} testID="post-show-diagnosis">
          {!diagnosisOpen ? (
            <Button kind="quiet" size="medium" onPress={openDiagnosis} testID="diagnosis-open">
              Something looked wrong on the stream
            </Button>
          ) : !diagnosis ? (
            <Text style={text.supporting}>Reading what the recorder saw…</Text>
          ) : (
            <>
              <Text style={text.rowTitle} testID="diagnosis-line">{diagnosis.line}</Text>
              {diagnosis.meaning ? <Text style={text.supporting}>{diagnosis.meaning}</Text> : null}
              {diagnosis.next ? <Text style={text.supporting}>{diagnosis.next}</Text> : null}
            </>
          )}
        </Card>

        <Button kind="main" onPress={() => router.push(recording?.id ? `/clip/edit/${recording.id}` : '/profile')} icon={<Icon.Film size={20} color={color.ink} />}>Make a clip</Button>
        <Button kind="quiet" size="medium" onPress={() => router.replace('/profile')}>Back to your profile</Button>
      </ScrollView>
    </Screen>
  );
}

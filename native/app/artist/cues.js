// Cue the cuts for the backing track.
//
// Korey, 1 Dec, point 7: "On step 4 of kit check where there is Track
// and headphone, there should be an option with a path that leads to
// cueing the cuts and saving them for the audio track."
//
// ── WHAT THE ARTIST DOES ──────────────────────────────────────
// Plays the track and taps a camera at each moment they want it. Each
// tap is a cue: "at 0:42, cut to Close". Save keeps them as the track's
// cue sheet, and in the show the director follows them while that track
// plays (the console, lib/cueTake.js cueToTake).
//
// A tap while the track is paused lands at the playhead too, so a cue
// can be placed exactly: pause, nudge, tap.
//
// ── WHAT IT IS MADE FROM ──────────────────────────────────────
// Nothing new. The track is the one already cued (src/backingTrack.js),
// so what plays here is what plays in the show. The sheet is saved
// through the website's own route (/api/cue-sheets) under the track's
// fingerprint, so it is the same sheet the website's editor opens, and
// anything made there that the phone does not edit (a library clip, a
// moving shot) is handed back untouched. The rules are lib/cueTake.js.
//
// Leaving stops the track, as leaving the track step does.
import { useCallback, useEffect, useRef, useState } from 'react';
import { View, ScrollView, Pressable, BackHandler } from 'react-native';
import { Text } from '../../src/ui/Text';
import { router } from 'expo-router';
import {
  Screen, Card, Button, ScreenHeader, Section, Empty, ErrorPanel, Skeleton, Icon,
  color, space, radius, surface, text, face,
} from '../../src/ui';
import { api } from '../../src/api';
import { useSession } from '../../src/session';
import { goBack } from '../../src/nav';
import { useBackingTrack, playheadNowMs } from '../../src/backingTrack';
import { CueNowLine } from '../../src/cueFollow';
import { TrackReadout } from '../../src/TrackReadout';
import {
  CUE_CAMERAS, cueFor, addCue, removeCue, editCue, cueExtras, cueClock, cueCountLine, cuesFromSheet, sheetBody, cuesDiffer, musicMs,
} from '@loud/lib/cueTake.js';
import { CueExtrasEditor } from '../../src/CueExtrasEditor';
import { glow } from '../../src/ui/Float';

const NUDGE_S = 5;

export default function CueTheCuts() {
  const { accessToken } = useSession();
  const backing = useBackingTrack();
  const t = backing.transport;
  const hasTrack = t.state !== 'empty';
  const trackHash = backing.rowHash || null;

  const [cues, setCues] = useState([]);
  const [saved, setSaved] = useState([]);        // what the server holds
  const kept = useRef([]);                       // cues the phone does not edit, handed back on save
  const [phase, setPhase] = useState('loading'); // loading | ready | failed
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);        // { kind: 'ok' | 'bad', line }
  const [open, setOpen] = useState(null);        // the cue whose technique and look are being set, by its moment and camera
  const changed = cuesDiffer(cues, saved);
  // The newest cues, for a tap that is answered a moment after it was made.
  const cuesRef = useRef(cues);
  cuesRef.current = cues;

  const load = useCallback(async () => {
    if (!accessToken || !trackHash) { setPhase('ready'); return; }
    setPhase('loading');
    const r = await api(`/api/cue-sheets?track_hash=${trackHash}`, { accessToken }).catch(() => ({ ok: false }));
    if (!r.ok) { setPhase('failed'); return; }
    const got = cuesFromSheet(r.data?.sheet);
    kept.current = got.kept;
    setCues(got.cues); setSaved(got.cues); setPhase('ready');
  }, [accessToken, trackHash]);
  useEffect(() => { load(); }, [load]);

  // Leaving stops the track. It stays cued for the show.
  const pauseRef = useRef(null);
  pauseRef.current = () => { if (backing.transport.state === 'playing') backing.togglePlay(); };
  useEffect(() => () => { pauseRef.current?.(); }, []);

  const leave = useCallback(() => { goBack('/artist/kit-check'); return true; }, []);
  useEffect(() => { const sub = BackHandler.addEventListener('hardwareBackPress', leave); return () => sub.remove(); }, [leave]);

  // Where the playhead is, asked at the moment of the press. What this
  // screen was last drawn with can be many seconds old: it does not
  // redraw as the track moves (src/cueFollow.js says why).
  const nudge = async (by) => {
    const now = (await playheadNowMs()) / 1000;
    backing.seek(Math.max(0, Math.min(backing.transport.durationS || 0, now + by)));
  };

  // ── WHEN A TAP LANDS ──────────────────────────────────────────
  // On the music the artist is hearing, which through Bluetooth
  // earphones is a little behind the playhead (lib/cueTake.js musicMs
  // has the reasoning). Wired earphones: the two are the same.
  async function tap(role) {
    const r = addCue(cuesRef.current, cueFor(role, musicMs(await playheadNowMs(), backing.delayMs)));
    setCues(r.cues);
    setNote({ kind: r.added ? 'ok' : 'bad', line: r.added ? `Cut to ${r.line}` : r.line });
  }

  async function save() {
    const body = sheetBody({ trackHash, title: backing.title, cues, kept: kept.current });
    if (!body) { setNote({ kind: 'bad', line: 'This track has no fingerprint on record, so its cuts cannot be saved. Delete it in Studio library and upload it again.' }); return; }
    setBusy(true); setNote(null);
    const r = await api('/api/cue-sheets', { method: 'POST', accessToken, body }).catch(() => ({ ok: false }));
    setBusy(false);
    if (!r.ok) { setNote({ kind: 'bad', line: r.data?.error === 'Invalid cues' ? 'One of those cuts could not be saved. Remove the last one and try again.' : 'We could not save your cuts. Check your connection and try again.' }); return; }
    setSaved(cues);
    setNote({ kind: 'ok', line: cues.length ? `Saved. ${cueCountLine(cues)} for this track.` : 'Saved. This track has no cuts.' });
  }

  if (!hasTrack) {
    return (
      <Screen>
        <View style={{ paddingTop: 52, gap: space.l }}>
          <ScreenHeader title="Cue the cuts" onBack={leave} />
          <View style={{ paddingHorizontal: space.screenEdge }}>
            <Empty
              icon={<Icon.Note size={24} color={color.ink} />}
              title="Choose a track first"
              body="Cuts are saved for a backing track. Choose one from your studio library, then come back."
              actionLabel="Open studio library"
              onAction={() => router.push('/settings/studio')}
              testID="cues-no-track"
            />
          </View>
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingTop: 52, paddingBottom: 48, gap: space.l }} keyboardShouldPersistTaps="handled">
        <ScreenHeader title="Cue the cuts" onBack={leave} />

        <View style={{ paddingHorizontal: space.screenEdge, gap: space.l }}>
          <Card style={{ gap: space.m }}>
            <View style={{ gap: 2 }}>
              <Text style={text.supporting}>Backing track</Text>
              <Text style={[text.rowTitle, { fontSize: 19 }]} numberOfLines={2} testID="cues-track">{backing.title || 'Your cued track'}</Text>
            </View>
            <TrackReadout cueHint testID="cues-readout" />
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <Button kind="quiet" size="medium" style={{ flex: 1 }} onPress={() => nudge(-NUDGE_S)} accessibilityLabel={`Back ${NUDGE_S} seconds`} testID="cues-back">−{NUDGE_S}s</Button>
              <Button kind="main" size="medium" style={{ flex: 1.4 }} onPress={backing.togglePlay} testID="cues-play">
                {t.state === 'playing' ? 'Pause' : t.state === 'ended' ? 'Play again' : 'Play'}
              </Button>
              <Button kind="quiet" size="medium" style={{ flex: 1 }} onPress={() => nudge(NUDGE_S)} accessibilityLabel={`Forward ${NUDGE_S} seconds`} testID="cues-forward">+{NUDGE_S}s</Button>
            </View>
            {backing.error ? <Text style={{ fontFamily: face.regular, fontSize: 15, color: color.red }}>{backing.error}</Text> : null}
          </Card>

          <Section title="Cut to">
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              {CUE_CAMERAS.map((c) => (
                <Pressable
                  key={c.role}
                  accessibilityRole="button"
                  accessibilityLabel={`Cut to ${c.label} here`}
                  onPress={() => tap(c.role)}
                  testID={`cue-${c.role}`}
                  style={({ pressed }) => ({ flex: 1, minHeight: 72, alignItems: 'center', justifyContent: 'center', gap: 4, ...glow('teal', { radius: 16, strong: pressed }) })}
                >
                  <Icon.Camera size={22} color={color.ink} />
                  <Text style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 17, color: color.ink }}>{c.label}</Text>
                </Pressable>
              ))}
            </View>
            <CueNowLine cues={cues} delayMs={backing.delayMs} />
            {note ? (
              <Text accessibilityLiveRegion="polite" testID="cues-note" style={{ fontFamily: face.regular, fontSize: 15, color: note.kind === 'bad' ? color.red : color.ink }}>{note.line}</Text>
            ) : null}
          </Section>

          <Section title={`Your cuts · ${cueCountLine(cues)}`}>
            {phase === 'loading' ? (
              <View style={{ gap: space.s }}><Skeleton height={56} radius={radius.card} /><Skeleton height={56} radius={radius.card} /></View>
            ) : phase === 'failed' ? (
              <ErrorPanel title="We could not load this track's cuts" body="Check your connection. Nothing you add is lost while you wait." onRetry={load} testID="cues-failed" />
            ) : cues.length === 0 ? (
              <Text style={text.supporting} testID="cues-empty">None yet. With no cuts the show stays on the camera you choose in the console.</Text>
            ) : (
              <View style={{ gap: space.s }}>
                {cues.map((c, i) => {
                  // Korey, 14 Dec: a cue also carries a technique (a shot
                  // size, a zoom, a pan, a bop, a dolly) and a look. The
                  // row says what it has; the sparkle opens the choices.
                  const key = `${c.timestamp_ms}-${c.slot_role}`;
                  const extras = cueExtras(c);
                  const isOpen = open === key;
                  return (
                    <View key={key} style={{ borderRadius: radius.card, backgroundColor: surface.quiet, paddingLeft: 14 }} testID={`cue-row-${i}`}>
                      <View style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: space.s }}>
                        <Pressable accessibilityRole="button" accessibilityLabel={`Go to ${cueClock(c.timestamp_ms)}`} onPress={() => backing.seek((c.timestamp_ms + (Number(backing.delayMs) || 0)) / 1000)} style={{ flex: 1, minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: 8 }} testID={`cue-go-${i}`}>
                          <Text style={[text.rowTitle, { width: 76, fontVariant: ['tabular-nums'] }]}>{cueClock(c.timestamp_ms)}</Text>
                          <View style={{ flex: 1, gap: 2 }}>
                            <Text style={text.body}>{CUE_CAMERAS.find((x) => x.role === c.slot_role)?.label}</Text>
                            {extras ? <Text style={text.supporting} testID={`cue-extras-line-${i}`}>{extras}</Text> : null}
                          </View>
                        </Pressable>
                        <Pressable accessibilityRole="button" accessibilityState={{ expanded: isOpen }} accessibilityLabel={`Technique and look for the cut at ${cueClock(c.timestamp_ms)}`} onPress={() => setOpen(isOpen ? null : key)} style={{ width: 48, height: 56, alignItems: 'center', justifyContent: 'center' }} testID={`cue-edit-${i}`}>
                          <Icon.Sparkle size={20} color={color.ink} />
                        </Pressable>
                        <Pressable accessibilityRole="button" accessibilityLabel={`Remove the cut at ${cueClock(c.timestamp_ms)}`} onPress={() => { setCues(removeCue(cues, i)); setNote(null); if (isOpen) setOpen(null); }} style={{ width: 48, height: 56, alignItems: 'center', justifyContent: 'center' }} testID={`cue-remove-${i}`}>
                          <Icon.Close size={20} color={color.ink} />
                        </Pressable>
                      </View>
                      {isOpen ? (
                        <View style={{ paddingRight: 14 }}>
                          <CueExtrasEditor cue={c} id={String(i)} onChange={(patch) => { setCues(editCue(cues, i, patch)); setNote(null); }} />
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            )}
          </Section>

          <View style={{ gap: space.sm }}>
            <Button kind="main" onPress={save} busy={busy} disabled={phase !== 'ready' || !changed} testID="cues-save">
              {changed ? 'Save these cuts' : 'Saved'}
            </Button>
            <Text style={[text.supporting, { textAlign: 'center' }]}>
              In the show, with the director on Auto, the picture follows these cuts while this track plays, and each camera does the technique and wears the look you gave its cut. Tap a camera in the console and it is yours until you go back to Auto.
            </Text>
          </View>
        </View>
      </ScrollView>
    </Screen>
  );
}

// native/src/group/GroupStagePanel.js — a group show's stage on the
// phone: the host's controls and a guest's view of them.
//
// The same words and the same rules as the website's panel
// (components/artist/board/GroupStage.jsx): lib/board/groupStageWords.js.
// The host: Talk, "Put on stage" beside each artist, and during a
// performance the sound switch. A guest: the list to read, and "End my
// turn" while they are the one on stage. Every control is 44 high or more.
import { View } from 'react-native';
import { Text } from '../ui/Text';
import { color, space, radius, textOnDark } from '../ui/tokens';
import { Button } from '../ui/Button';
import { Skeleton } from '../ui/states';
import { seatOnStage } from '@loud/lib/pipeline/groupShow.js';
import { seatLine, soundLine, guestLine } from '@loud/lib/board/groupStageWords.js';

export function GroupStagePanel({ stage, inRoom = [], live = false, busy = false, onPerform, onTalk, onSound, say = () => {} }) {
  if (!stage) return <View style={{ gap: space.sm }} accessibilityLabel="Loading who is in the show"><Skeleton height={48} /><Skeleton height={48} /><Skeleton height={48} /></View>;
  const host = stage.host;
  const on = seatOnStage(stage.view);
  const run = async (fn) => { const r = await fn(); if (r && !r.ok && r.error) say(r.error); };
  return (
    <View style={{ gap: space.m }} testID="group-stage">
      {host ? (
        <Button kind={on ? 'main' : 'quietDark'} size="medium" disabled={busy || !on} onPress={() => run(onTalk)} testID="group-talk">{on ? 'Talk: bring everybody back' : 'Everybody is talking'}</Button>
      ) : <Text style={textOnDark.body} testID="group-guest-line">{guestLine(stage)}</Text>}

      <View style={{ gap: space.sm }} testID="group-seats">
        {stage.seats.map((seat) => {
          const line = seatLine(seat, { inRoom, live });
          const lit = line.state === 'on_stage';
          return (
            <View key={seat.slot} testID={`group-seat-${seat.slot}`} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 52, paddingVertical: 6, paddingHorizontal: space.m, borderRadius: radius.field, borderWidth: 2, borderColor: lit ? color.teal : 'transparent', backgroundColor: lit ? 'rgba(46,196,182,0.14)' : 'rgba(253,255,252,0.06)' }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={textOnDark.rowTitle}>{line.name}</Text>
                {line.tags.length ? <Text numberOfLines={1} style={textOnDark.supporting}>{line.tags.join(' · ')}</Text> : null}
              </View>
              {host && line.canPerform ? <Button kind="quietDark" size="medium" disabled={busy} onPress={() => run(() => onPerform(seat.slot))} testID={`group-perform-${seat.slot}`}>Put on stage</Button> : null}
              {!host && seat.me && seat.onStage ? <Button kind="quietDark" size="medium" disabled={busy} onPress={() => run(onTalk)} testID="group-end-turn">End my turn</Button> : null}
            </View>
          );
        })}
      </View>

      {on ? (
        <View style={{ gap: space.sm }} testID="group-sound">
          <Text style={textOnDark.label}>Sound</Text>
          <Text style={textOnDark.body}>{soundLine(stage)}</Text>
          {host ? (
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <Button kind={stage.sound !== 'everyone' ? 'main' : 'quietDark'} size="medium" style={{ flex: 1 }} disabled={busy} onPress={() => run(() => onSound('performer'))} testID="group-sound-performer">Performer only</Button>
              <Button kind={stage.sound === 'everyone' ? 'main' : 'quietDark'} size="medium" style={{ flex: 1 }} disabled={busy} onPress={() => run(() => onSound('everyone'))} testID="group-sound-everyone">Everybody heard</Button>
            </View>
          ) : null}
        </View>
      ) : null}
      {host ? <Text style={textOnDark.supporting}>Ask everybody to wear earphones: a speaker next to an open microphone echoes into the show.</Text> : null}
    </View>
  );
}

// The chat box: a smiley, the words, and a paper plane.
//
// Korey, 1 Dec: "In the chat text box, put a small paper plane icon and
// smiley icon. From the smiley pane, they can have one panel for emojis,
// and another tab for reactions. No need for the React button since they
// can pick it from the smiley/reaction pane. Artist should have this
// pane as well." And after trying the first build on a device: "The chat
// box still has a literal send button."
//
// One component for the viewer's screen and the artist's console, so the
// two cannot drift.
//
//   smiley       opens the pane under the box, and closes it again
//   Emoji tab    Google's emoji (lib/emojiSet.js); a tap adds it to
//                what is being typed
//   Reactions    a tap sends it at once: a reaction is a reflex, not a
//                message. The six here are stand-ins until Loudentify's
//                own are drawn; the list is lib/reactions.js.
//   paper plane  sends what is typed
//
// Every control is 44 or more, and the pane sits under the box rather
// than over the picture.
import { useState } from 'react';
import { View, Pressable, Image, ScrollView, Keyboard } from 'react-native';
import { Text, TextInput } from '../ui/Text';
import Svg, { Path, Circle } from 'react-native-svg';
import { color, face, surface } from '../ui';
import { EMOJI_GROUPS, emojiFor, splitEmoji } from '@loud/lib/emojiSet.js';
import { REACTION_EMOJI } from '@loud/lib/reactions.js';
import { EMOJI_IMAGE } from './emojiImages';
import { FloatPressable, glow } from '../ui/Float';

const TOUCH = 44;

function SmileGlyph({ size = 24, tint = color.porcelain }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={tint} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <Circle cx="12" cy="12" r="9" />
      <Path d="M8.5 14.5a4.2 4.2 0 0 0 7 0" />
      <Circle cx="9" cy="10" r="0.7" fill={tint} />
      <Circle cx="15" cy="10" r="0.7" fill={tint} />
    </Svg>
  );
}

function PlaneGlyph({ size = 22, tint = color.ink }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={tint} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M21 3L3 10.6l7 2.8 2.8 7z" />
      <Path d="M21 3L10 13.4" />
    </Svg>
  );
}

/** One of Google's drawings, or the plain character for an emoji outside the set. */
export function EmojiPicture({ char, size = 28 }) {
  const e = emojiFor(char);
  const source = e ? EMOJI_IMAGE[e.code] : null;
  if (!source) return <Text style={{ fontSize: size * 0.85, lineHeight: size }}>{char}</Text>;
  return <Image source={source} style={{ width: size, height: size }} accessibilityLabel={e.name} />;
}

/**
 * A chat message, with the emoji in it drawn as Google's pictures so it
 * looks the same on every phone. `style` is the text style.
 */
export function EmojiText({ children, style, emojiSize = 20, ...rest }) {
  const parts = splitEmoji(children);
  return (
    <Text style={style} {...rest}>
      {parts.map((p, i) => (p.emoji && EMOJI_IMAGE[p.emoji.code]
        ? <Image key={i} source={EMOJI_IMAGE[p.emoji.code]} style={{ width: emojiSize, height: emojiSize }} accessibilityLabel={p.emoji.name} />
        : <Text key={i}>{p.text ?? p.emoji.char}</Text>))}
    </Text>
  );
}

function Tab({ label, on, onPress, testID }) {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      testID={testID}
      style={{ flex: 1, height: TOUCH, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 2, borderBottomColor: on ? color.teal : 'transparent' }}
    >
      <Text style={{ fontFamily: on ? face.bold : face.regular, fontWeight: on ? '700' : '400', fontSize: 17, color: color.porcelain }}>{label}</Text>
    </Pressable>
  );
}

/**
 * @param value, onChangeText  what is being typed
 * @param onSend       () => void, sends what is typed
 * @param onReact      (emoji) => void, sends a reaction; leave out to hide the Reactions tab's sending
 * @param onFocus      called when the box or the smiley is touched (a viewer who is not signed in is asked to here)
 * @param sending      true while a message is on its way
 * @param maxLength    the longest message the server takes
 */
export function ChatBox({ value, onChangeText, onSend, onReact, onFocus, placeholder = 'Say something', sending = false, maxLength = 500, bottomInset = 0, onPaneChange }) {
  const [pane, setPane] = useState(false);
  const [tab, setTab] = useState('emoji');
  const [group, setGroup] = useState(EMOJI_GROUPS[0].key);
  const canSend = Boolean(String(value || '').trim()) && !sending;
  const shown = EMOJI_GROUPS.find((g) => g.key === group) || EMOJI_GROUPS[0];

  const showPane = (next) => { setPane(next); onPaneChange?.(next); };
  const togglePane = () => {
    onFocus?.();
    if (!pane) Keyboard.dismiss();
    showPane(!pane);
  };

  return (
    <View style={{ backgroundColor: pane ? 'rgba(1,22,39,0.94)' : 'transparent' }} testID="chat-box">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingTop: 8, paddingBottom: pane ? 8 : 8 + bottomInset }}>
        <View style={{ flex: 1, minHeight: 48, borderRadius: 14, flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(1,22,39,0.72)', borderWidth: 1, borderColor: 'rgba(253,255,252,0.35)', paddingLeft: 2, paddingRight: 2 }}>
          <FloatPressable
            accessibilityRole="button"
            accessibilityLabel={pane ? 'Close emoji and reactions' : 'Emoji and reactions'}
            accessibilityState={{ expanded: pane }}
            onPress={togglePane}
            testID="chat-smiley"
            style={({ pressed }) => ({ width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center', ...(pane ? glow('teal', { radius: 12 }) : null), opacity: pressed ? 0.7 : 1 })}
          >
            <SmileGlyph tint={pane ? color.teal : color.porcelain} />
          </FloatPressable>
          <TextInput
            value={value}
            onChangeText={onChangeText}
            onFocus={() => { showPane(false); onFocus?.(); }}
            placeholder={placeholder}
            placeholderTextColor={surface.placeholderOnDark}
            accessibilityLabel="Write a message"
            maxLength={maxLength}
            returnKeyType="send"
            blurOnSubmit={false}
            onSubmitEditing={() => { if (canSend) onSend(); }}
            testID="chat-input"
            style={{ flex: 1, minHeight: TOUCH, paddingHorizontal: 6, color: color.porcelain, fontFamily: face.regular, fontSize: 17 }}
          />
          <FloatPressable
            accessibilityRole="button"
            accessibilityLabel="Send"
            accessibilityState={{ disabled: !canSend }}
            disabled={!canSend}
            onPress={onSend}
            testID="chat-send"
            style={({ pressed }) => ({ width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center', ...glow('teal', { radius: 12, strong: true }), opacity: !canSend ? 0.45 : pressed ? 0.8 : 1 })}
          >
            <PlaneGlyph tint={color.porcelain} />
          </FloatPressable>
        </View>
      </View>

      {pane ? (
        <View style={{ paddingBottom: bottomInset + 8 }} testID="chat-pane">
          <View style={{ flexDirection: 'row', paddingHorizontal: 12 }} accessibilityRole="tablist">
            <Tab label="Emoji" on={tab === 'emoji'} onPress={() => setTab('emoji')} testID="chat-tab-emoji" />
            <Tab label="Reactions" on={tab === 'reactions'} onPress={() => setTab('reactions')} testID="chat-tab-reactions" />
          </View>

          {tab === 'emoji' ? (
            <>
              <View style={{ flexDirection: 'row', paddingHorizontal: 12, gap: 6, paddingVertical: 8 }}>
                {EMOJI_GROUPS.map((g) => (
                  <FloatPressable
                    key={g.key}
                    accessibilityRole="button"
                    accessibilityState={{ selected: g.key === group }}
                    onPress={() => setGroup(g.key)}
                    testID={`chat-group-${g.key}`}
                    style={{ flex: 1, height: TOUCH, alignItems: 'center', justifyContent: 'center', ...glow(g.key === group ? 'teal' : 'porcelain', { radius: 12, strong: g.key === group }) }}
                  >
                    <Text numberOfLines={1} style={{ fontFamily: g.key === group ? face.bold : face.regular, fontWeight: g.key === group ? '700' : '400', fontSize: 16, color: color.porcelain }}>{g.label}</Text>
                  </FloatPressable>
                ))}
              </View>
              <ScrollView style={{ height: 196 }} contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 8 }} keyboardShouldPersistTaps="always">
                {shown.emoji.map((e) => (
                  <Pressable
                    key={e.code}
                    accessibilityRole="button"
                    accessibilityLabel={e.name}
                    onPress={() => onChangeText(`${value || ''}${e.char}`.slice(0, maxLength))}
                    testID={`chat-emoji-${e.code}`}
                    style={({ pressed }) => ({ width: '14.28%', height: 48, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}
                  >
                    <EmojiPicture char={e.char} size={32} />
                  </Pressable>
                ))}
              </ScrollView>
            </>
          ) : (
            <View style={{ height: 196 + 60, paddingHorizontal: 12, paddingTop: 12, gap: 10 }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                {REACTION_EMOJI.map((r) => (
                  <FloatPressable
                    key={r}
                    accessibilityRole="button"
                    accessibilityLabel={`React with ${emojiFor(r)?.name || 'this'}`}
                    onPress={() => onReact?.(r)}
                    testID={`chat-reaction-${emojiFor(r)?.code || r}`}
                    style={({ pressed }) => ({ width: 64, height: 64, alignItems: 'center', justifyContent: 'center', ...glow('violet', { radius: 16 }), transform: [{ scale: pressed ? 0.9 : 1 }] })}
                  >
                    <EmojiPicture char={r} size={38} />
                  </FloatPressable>
                ))}
              </View>
              <Text style={{ fontFamily: face.regular, fontSize: 15, color: '#dbe5ec' }}>A tap sends it straight away.</Text>
            </View>
          )}
        </View>
      ) : null}
    </View>
  );
}

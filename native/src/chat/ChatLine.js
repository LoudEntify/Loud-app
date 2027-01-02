// One line of chat: the name in that person's own colour and bold, the
// words in plain weight, no bubble behind either.
//
// Korey, 1 Jan 2027: "remove the pill background and use randomized
// colors to accentuate chats ... user name should be bold. Chat content
// should not be boldened." The colour is picked from the name, so one
// person keeps one colour for the whole show.
import { Text } from 'react-native';
import { color, face } from '../ui/tokens';
import { overPicture } from '../ui/Float';
import { nameColour } from './colours';
import { EmojiText } from './ChatBox';

export function ChatLine({ author, body, dark = true, size = 16, lines }) {
  return (
    <Text numberOfLines={lines} style={[{ fontFamily: face.regular, fontWeight: '400', fontSize: size, lineHeight: size + 6, color: dark ? color.porcelain : color.ink }, dark ? overPicture : null]}>
      <Text style={{ fontFamily: face.bold, fontWeight: '700', color: nameColour(author, dark) }}>{author}  </Text>
      <EmojiText>{body}</EmojiText>
    </Text>
  );
}

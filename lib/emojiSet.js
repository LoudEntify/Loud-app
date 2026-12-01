// lib/emojiSet.js
// ─────────────────────────────────────────────────────────────
// The emoji in Loudentify's own pane.
//
// Korey, 1 Dec: "can you implement the google emoji." Google's set is
// Noto Color Emoji, published under the Apache 2.0 licence, which allows
// use in a commercial app as long as the licence notice travels with it
// (native/assets/emoji/LICENSE). Apple's emoji may not be bundled.
//
// Why pictures and not just characters: an emoji character is drawn by
// whatever font the phone has, so the same message looks one way on a
// Pixel, another on a Samsung and another on an iPhone. The pictures in
// native/assets/emoji are Google's own drawings, so the pane and the
// chat look the same on every device.
//
// The list is chosen, not complete: the ones people use at a show,
// in five groups. A message still holds ordinary emoji characters, so
// it reads correctly anywhere, including on the website.
//
// GENERATED from emoji-datasource-google (Noto Emoji v2.048, Emoji 16).
// To change the set, change the list and run the generator again
// (docs/DECISIONS.md, 1 Dec 2026), so this file, the pictures and
// native/src/chat/emojiImages.js stay in step. Imports nothing.
// ─────────────────────────────────────────────────────────────

export const EMOJI_GROUPS = Object.freeze([
  {
    "key": "faces",
    "label": "Faces",
    "emoji": [
      {
        "code": "1f600",
        "char": "😀",
        "name": "grinning face"
      },
      {
        "code": "1f603",
        "char": "😃",
        "name": "smiling face with open mouth"
      },
      {
        "code": "1f604",
        "char": "😄",
        "name": "smiling face with open mouth and smiling eyes"
      },
      {
        "code": "1f601",
        "char": "😁",
        "name": "grinning face with smiling eyes"
      },
      {
        "code": "1f606",
        "char": "😆",
        "name": "smiling face with open mouth and tightly-closed eyes"
      },
      {
        "code": "1f605",
        "char": "😅",
        "name": "smiling face with open mouth and cold sweat"
      },
      {
        "code": "1f602",
        "char": "😂",
        "name": "face with tears of joy"
      },
      {
        "code": "1f923",
        "char": "🤣",
        "name": "rolling on the floor laughing"
      },
      {
        "code": "1f60a",
        "char": "😊",
        "name": "smiling face with smiling eyes"
      },
      {
        "code": "1f607",
        "char": "😇",
        "name": "smiling face with halo"
      },
      {
        "code": "1f642",
        "char": "🙂",
        "name": "slightly smiling face"
      },
      {
        "code": "1f609",
        "char": "😉",
        "name": "winking face"
      },
      {
        "code": "1f60d",
        "char": "😍",
        "name": "smiling face with heart-shaped eyes"
      },
      {
        "code": "1f970",
        "char": "🥰",
        "name": "smiling face with smiling eyes and three hearts"
      },
      {
        "code": "1f618",
        "char": "😘",
        "name": "face throwing a kiss"
      },
      {
        "code": "1f60e",
        "char": "😎",
        "name": "smiling face with sunglasses"
      },
      {
        "code": "1f929",
        "char": "🤩",
        "name": "grinning face with star eyes"
      },
      {
        "code": "1f973",
        "char": "🥳",
        "name": "face with party horn and party hat"
      },
      {
        "code": "1f62d",
        "char": "😭",
        "name": "loudly crying face"
      },
      {
        "code": "1f622",
        "char": "😢",
        "name": "crying face"
      },
      {
        "code": "1f62e",
        "char": "😮",
        "name": "face with open mouth"
      },
      {
        "code": "1f631",
        "char": "😱",
        "name": "face screaming in fear"
      },
      {
        "code": "1f92f",
        "char": "🤯",
        "name": "shocked face with exploding head"
      },
      {
        "code": "1f634",
        "char": "😴",
        "name": "sleeping face"
      },
      {
        "code": "1f914",
        "char": "🤔",
        "name": "thinking face"
      },
      {
        "code": "1f644",
        "char": "🙄",
        "name": "face with rolling eyes"
      },
      {
        "code": "1f624",
        "char": "😤",
        "name": "face with look of triumph"
      },
      {
        "code": "1f621",
        "char": "😡",
        "name": "pouting face"
      },
      {
        "code": "1f97a",
        "char": "🥺",
        "name": "face with pleading eyes"
      },
      {
        "code": "1f60c",
        "char": "😌",
        "name": "relieved face"
      },
      {
        "code": "1f917",
        "char": "🤗",
        "name": "hugging face"
      },
      {
        "code": "1faf6",
        "char": "🫶",
        "name": "heart hands"
      }
    ]
  },
  {
    "key": "hands",
    "label": "Hands",
    "emoji": [
      {
        "code": "1f44f",
        "char": "👏",
        "name": "clapping hands sign"
      },
      {
        "code": "1f64c",
        "char": "🙌",
        "name": "person raising both hands in celebration"
      },
      {
        "code": "1f44d",
        "char": "👍",
        "name": "thumbs up sign"
      },
      {
        "code": "1f44e",
        "char": "👎",
        "name": "thumbs down sign"
      },
      {
        "code": "1f64f",
        "char": "🙏",
        "name": "person with folded hands"
      },
      {
        "code": "1f4aa",
        "char": "💪",
        "name": "flexed biceps"
      },
      {
        "code": "1f91d",
        "char": "🤝",
        "name": "handshake"
      },
      {
        "code": "270c-fe0f",
        "char": "✌️",
        "name": "victory hand"
      },
      {
        "code": "1f91e",
        "char": "🤞",
        "name": "hand with index and middle fingers crossed"
      },
      {
        "code": "1f918",
        "char": "🤘",
        "name": "sign of the horns"
      },
      {
        "code": "1f44b",
        "char": "👋",
        "name": "waving hand sign"
      },
      {
        "code": "1f919",
        "char": "🤙",
        "name": "call me hand"
      },
      {
        "code": "1f44c",
        "char": "👌",
        "name": "ok hand sign"
      },
      {
        "code": "270a",
        "char": "✊",
        "name": "raised fist"
      }
    ]
  },
  {
    "key": "hearts",
    "label": "Hearts",
    "emoji": [
      {
        "code": "2764-fe0f",
        "char": "❤️",
        "name": "heavy black heart"
      },
      {
        "code": "1f9e1",
        "char": "🧡",
        "name": "orange heart"
      },
      {
        "code": "1f49b",
        "char": "💛",
        "name": "yellow heart"
      },
      {
        "code": "1f49a",
        "char": "💚",
        "name": "green heart"
      },
      {
        "code": "1f499",
        "char": "💙",
        "name": "blue heart"
      },
      {
        "code": "1f49c",
        "char": "💜",
        "name": "purple heart"
      },
      {
        "code": "1f5a4",
        "char": "🖤",
        "name": "black heart"
      },
      {
        "code": "1f90d",
        "char": "🤍",
        "name": "white heart"
      },
      {
        "code": "1f494",
        "char": "💔",
        "name": "broken heart"
      },
      {
        "code": "1f496",
        "char": "💖",
        "name": "sparkling heart"
      },
      {
        "code": "1f4af",
        "char": "💯",
        "name": "hundred points symbol"
      }
    ]
  },
  {
    "key": "music",
    "label": "Music",
    "emoji": [
      {
        "code": "1f3a4",
        "char": "🎤",
        "name": "microphone"
      },
      {
        "code": "1f3a7",
        "char": "🎧",
        "name": "headphone"
      },
      {
        "code": "1f3b5",
        "char": "🎵",
        "name": "musical note"
      },
      {
        "code": "1f3b6",
        "char": "🎶",
        "name": "multiple musical notes"
      },
      {
        "code": "1f3b8",
        "char": "🎸",
        "name": "guitar"
      },
      {
        "code": "1f3b9",
        "char": "🎹",
        "name": "musical keyboard"
      },
      {
        "code": "1f941",
        "char": "🥁",
        "name": "drum with drumsticks"
      },
      {
        "code": "1f3b7",
        "char": "🎷",
        "name": "saxophone"
      },
      {
        "code": "1f3ba",
        "char": "🎺",
        "name": "trumpet"
      },
      {
        "code": "1f3bb",
        "char": "🎻",
        "name": "violin"
      },
      {
        "code": "1f3bc",
        "char": "🎼",
        "name": "musical score"
      },
      {
        "code": "1f4fb",
        "char": "📻",
        "name": "radio"
      },
      {
        "code": "1f50a",
        "char": "🔊",
        "name": "speaker with three sound waves"
      },
      {
        "code": "1f399-fe0f",
        "char": "🎙️",
        "name": "studio microphone"
      }
    ]
  },
  {
    "key": "party",
    "label": "Party",
    "emoji": [
      {
        "code": "1f525",
        "char": "🔥",
        "name": "fire"
      },
      {
        "code": "2728",
        "char": "✨",
        "name": "sparkles"
      },
      {
        "code": "1f389",
        "char": "🎉",
        "name": "party popper"
      },
      {
        "code": "1f38a",
        "char": "🎊",
        "name": "confetti ball"
      },
      {
        "code": "2b50",
        "char": "⭐",
        "name": "white medium star"
      },
      {
        "code": "1f31f",
        "char": "🌟",
        "name": "glowing star"
      },
      {
        "code": "1f4ab",
        "char": "💫",
        "name": "dizzy symbol"
      },
      {
        "code": "26a1",
        "char": "⚡",
        "name": "high voltage sign"
      },
      {
        "code": "1f680",
        "char": "🚀",
        "name": "rocket"
      },
      {
        "code": "1f451",
        "char": "👑",
        "name": "crown"
      },
      {
        "code": "1f3c6",
        "char": "🏆",
        "name": "trophy"
      },
      {
        "code": "1f483",
        "char": "💃",
        "name": "dancer"
      },
      {
        "code": "1f57a",
        "char": "🕺",
        "name": "man dancing"
      },
      {
        "code": "1f381",
        "char": "🎁",
        "name": "wrapped present"
      },
      {
        "code": "1f308",
        "char": "🌈",
        "name": "rainbow"
      },
      {
        "code": "2600-fe0f",
        "char": "☀️",
        "name": "black sun with rays"
      },
      {
        "code": "1f319",
        "char": "🌙",
        "name": "crescent moon"
      },
      {
        "code": "1f48e",
        "char": "💎",
        "name": "gem stone"
      },
      {
        "code": "1f440",
        "char": "👀",
        "name": "eyes"
      },
      {
        "code": "1f4a5",
        "char": "💥",
        "name": "collision symbol"
      }
    ]
  }
]);

/** Every emoji in the set, in order. */
export const EMOJI_ALL = Object.freeze(EMOJI_GROUPS.flatMap((g) => g.emoji));

const BY_CHAR = new Map(EMOJI_ALL.map((e) => [e.char, e]));
// Without the "show as emoji" mark some keyboards leave it off: the
// heart is the usual one.
for (const e of EMOJI_ALL) { const bare = e.char.replace(/\uFE0F/g, ''); if (!BY_CHAR.has(bare)) BY_CHAR.set(bare, e); }

/** The set's entry for a character, or null when it is not one of ours. */
export const emojiFor = (char) => BY_CHAR.get(char) || null;

// Longest first, so a two-part emoji is matched whole.
const PATTERN = new RegExp(`(${[...BY_CHAR.keys()].sort((a, b) => b.length - a.length).map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'u');

/**
 * A message cut into pieces to draw: { text } for words, { emoji } for
 * one of ours. Emoji that are not in the set stay as text and are drawn
 * by the phone, which is still an emoji, just not Google's drawing.
 */
export function splitEmoji(message) {
  const s = String(message ?? '');
  if (!s) return [];
  return s.split(PATTERN).filter((part) => part !== '').map((part) => {
    const e = BY_CHAR.get(part);
    return e ? { emoji: e } : { text: part };
  });
}

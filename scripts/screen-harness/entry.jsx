import React from 'react';
import { createRoot } from 'react-dom/client';
import { View } from 'react-native';
import { useBackingTrack } from '../../native/src/backingTrack.js';
import KitCheck from '../../native/app/artist/kit-check.js';
import CameraOnly from '../../native/app/camera.js';
import Schedule from '../../native/app/artist/schedule.js';
import Cues from '../../native/app/artist/cues.js';
import Show from '../../native/app/show/[id].js';
import Profile from '../../native/app/(tabs)/profile.js';
import Discover from '../../native/app/(tabs)/discover.js';
import Console from '../../native/app/artist/console/[id].js';
import { Keyboard } from 'react-native';
// The pretend keyboard. react-native-web has none, so the harness says
// where its top edge is: __keyboard(520) opens it there, __keyboard(null)
// puts it away. The app hears it through the same Keyboard events a
// phone sends.
const kbSubs = new Map();
Keyboard.addListener = (name, fn) => { const set = kbSubs.get(name) || new Set(); kbSubs.set(name, set); set.add(fn); return { remove: () => set.delete(fn) }; };
globalThis.__keyboard = (topY) => {
  const fire = (n, e) => [...(kbSubs.get(n) || [])].forEach((f) => f(e));
  if (topY == null) fire('keyboardDidHide', {});
  else fire('keyboardDidShow', { endCoordinates: { screenX: 0, screenY: topY, width: window.innerWidth, height: window.innerHeight - topY } });
};
import { ChatBox, EmojiText } from '../../native/src/chat/ChatBox.js';
import { Text } from 'react-native';
function ChatDemo() {
  const [v, setV] = React.useState('');
  const [log, setLog] = React.useState([{ id: 1, author: 'Ada', body: 'Love this one \u2764\uFE0F\uD83D\uDD25 play it again \uD83E\uDD84' }]);
  return (
    <View style={{ flex: 1, backgroundColor: '#2a4258', justifyContent: 'flex-end' }}>
      <View style={{ padding: 12, gap: 6 }}>
        {log.map((c) => <Text key={c.id} style={{ color: '#fdfffc', fontSize: 16 }} testID={`msg-${c.id}`}><Text style={{ color: '#ff9f1c', fontWeight: '700' }}>{c.author} </Text><EmojiText>{c.body}</EmojiText></Text>)}
      </View>
      <ChatBox value={v} onChangeText={setV} bottomInset={16}
        onSend={() => { globalThis.__phone.calls.push(['send', v]); setLog((l) => [...l, { id: l.length + 1, author: 'You', body: v }]); setV(''); }}
        onReact={(e) => globalThis.__phone.calls.push(['react', e])} />
    </View>
  );
}
globalThis.fetch = async (url, o) => ({ ok: true, json: async () => ({ bytes: 400 * 1024 }) });
function Grab() { const b = useBackingTrack(); globalThis.__backing = b; return null; }
const root = createRoot(document.getElementById('root'));
globalThis.__mount = () => root.render(<View style={{ width: '100vw', height: '100vh' }}><Grab />{({ camera: <CameraOnly />, chat: <ChatDemo />, schedule: <Schedule />, cues: <Cues />, show: <Show />, profile: <Profile />, discover: <Discover />, console: <Console /> })[new URLSearchParams(location.search).get('screen')] || <KitCheck />}</View>);
globalThis.__unmount = () => root.render(null);
globalThis.__mount();

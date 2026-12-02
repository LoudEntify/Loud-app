// Draws native screens in a browser, against a pretend phone.
//
// WHY. Nobody but Korey has a phone with the app on it, and "it bundles"
// is not "it works". This builds a native screen with esbuild, swapping
// React Native for react-native-web and everything that needs a real
// phone (the camera module, LiveKit, Expo's native pieces, the session,
// the API) for the small stand-ins in mocks/. run.mjs then walks the
// screen in Chromium: presses every button, checks what reached the
// pretend phone, checks that no two tappable things overlap and each is
// at least 44 high, and saves a picture of every step to out/shots/.
//
// It is NOT the phone. Fonts, the real camera, real audio and Android's
// own drawing are not here, so the device checklist in
// docs/NEEDS_KOREY.md still stands. What it does catch is a screen that
// throws, a button that does nothing, a loop, and a layout that does not
// fit. It is not run in CI: it needs its own `npm install` here.
//
//   cd scripts/screen-harness && npm install && npm run walk
import { build } from 'esbuild';
import path from 'node:path';
import fs from 'node:fs';
const H = path.dirname(new URL(import.meta.url).pathname);
const REPO = path.resolve(H, '../..');
const m = (f) => path.join(H, 'mocks', f);
const byPath = [
  [/modules\/loud-camera(\/index(\.js)?)?$/, m('loud-camera.js')],
  [/src\/session$/, m('session.js')], [/src\/api$/, m('api.js')], [/\.\/api$/, m('api.js')],
  [/cameraSession$/, m('cameraSession.js')],
  [/src\/upload$/, m('upload.js')],
  [/\/config$/, m('misc.js')], [/micPermission$/, m('misc.js')], [/trackLoader$/, m('misc.js')],
];
const byName = {
  'expo-router': m('expo.js'), 'expo-camera': m('expo.js'), 'expo-blur': m('expo.js'), 'expo-linear-gradient': m('expo.js'),
  'expo-battery': m('expo.js'), 'expo-device': m('expo.js'), 'expo-crypto': m('expo.js'), 'react-native-safe-area-context': m('expo.js'),
  '@livekit/react-native': m('expo.js'), '@livekit/react-native-webrtc': m('expo.js'), '@react-native-async-storage/async-storage': m('expo.js'), 'react-native-svg': m('svg.js'),
  'expo-keep-awake': m('expo.js'), 'react-native-qrcode-svg': m('qr.js'),
  'expo-haptics': m('expo.js'), 'expo-modules-core': m('expo.js'),
  'expo-video': m('video.js'),
  'livekit-client': m('livekit-client.js'),
  'react-native-youtube-iframe': m('youtube.js'),
  'react-native': path.join(H, 'node_modules/react-native-web/dist/index.js'),
  react: path.join(H, 'node_modules/react/index.js'), 'react/jsx-runtime': path.join(H, 'node_modules/react/jsx-runtime.js'),
  'react-dom/client': path.join(H, 'node_modules/react-dom/client.js'), 'react-dom': path.join(H, 'node_modules/react-dom/index.js'),
};
await build({
  entryPoints: [path.join(H, 'entry.jsx')], bundle: true, outfile: path.join(H, 'out/app.js'), format: 'iife',
  loader: { '.js': 'jsx', '.png': 'dataurl' }, jsx: 'automatic', define: { 'process.env.NODE_ENV': '"development"', __DEV__: 'true', global: 'globalThis', 'process.env.EXPO_PUBLIC_API_BASE': '""' },
  logLevel: 'warning',
  plugins: [{ name: 'mocks', setup(b) {
    b.onResolve({ filter: /.*/ }, (a) => {
      if (a.importer.includes('/mocks/') && a.path === 'react-native') return { path: byName['react-native'] };
      if (byName[a.path]) return { path: byName[a.path] };
      if (a.path.startsWith('@loud/lib/')) return { path: path.join(REPO, 'lib', a.path.slice('@loud/lib/'.length)) };
      if (a.path.startsWith('.') && a.importer.startsWith(REPO)) { const full = path.resolve(a.resolveDir, a.path); for (const [re, to] of byPath) if (re.test(full)) return { path: to }; }
      return null;
    });
  } }],
});
fs.copyFileSync(path.join(H, 'index.html'), path.join(H, 'out/index.html'));
// The app's own font, from the app's own packages, so text is the width it will be on the phone.
for (const f of ['400Regular/PTSansNarrow_400Regular.ttf', '700Bold/PTSansNarrow_700Bold.ttf']) {
  const from = path.join(REPO, 'native/node_modules/@expo-google-fonts/pt-sans-narrow', f);
  if (fs.existsSync(from)) fs.copyFileSync(from, path.join(H, 'out', path.basename(f)));
}
console.log('built');

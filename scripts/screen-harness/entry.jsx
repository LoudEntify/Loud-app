import React from 'react';
import { createRoot } from 'react-dom/client';
import { View } from 'react-native';
import { useBackingTrack } from '../../native/src/backingTrack.js';
import KitCheck from '../../native/app/artist/kit-check.js';
import CameraOnly from '../../native/app/camera.js';
globalThis.fetch = async (url, o) => ({ ok: true, json: async () => ({ bytes: 400 * 1024 }) });
function Grab() { const b = useBackingTrack(); globalThis.__backing = b; return null; }
const root = createRoot(document.getElementById('root'));
globalThis.__mount = () => root.render(<View style={{ width: '100vw', height: '100vh' }}><Grab />{new URLSearchParams(location.search).get('screen') === 'camera' ? <CameraOnly /> : <KitCheck />}</View>);
globalThis.__unmount = () => root.render(null);
globalThis.__mount();

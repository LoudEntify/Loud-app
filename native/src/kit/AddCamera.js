// Add a camera, from kit check step 2.
//
// Korey, 1 Dec: "When I click add camera, the added camera device should
// default to a camera only mode without access to other settings, while
// the main device has all the settings. This role assignment makes
// camera pairing easy."
//
// So this asks nothing. The main device stays the main camera, the next
// device gets the next free job (lib/cameraLink.js nextCameraRole), and
// what is on screen is the one thing the other device needs: a code to
// scan, the same code to type, and how long it is good for. When the new
// camera's picture arrives in the room this closes by itself, and the
// artist is back on step 2 looking at it.
//
// The code is the one /api/camfeed/pair has always minted: single use,
// ten minutes. The QR holds <site>/cam/pair?code=..., so a device
// without the app can open it in a browser, and the app's own scanner
// reads the code out of it.
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Text } from '../ui/Text';
import QRCode from 'react-native-qrcode-svg';
import { color, face } from '../ui';
import { cameraChoices, firstCameraChoice, cameraTitle, spacedCode, CAMERAS_FULL_LINE, MAIN_MOVES_LINE } from '@loud/lib/cameraLink.js';
import { api } from '../api';
import { API_BASE } from '../config';
import { Panel, Pill, Mark, kitText } from './KitChrome';

/** Minutes left on a code, floored, never below zero. Null when the time cannot be read. */
export function minutesLeft(expiresAt, now = Date.now()) {
  const ms = Date.parse(expiresAt || '') - now;
  return Number.isNaN(ms) ? null : Math.max(0, Math.floor(ms / 60000));
}

/**
 * @param accessToken   the artist's session
 * @param rolesSending  roles of the added cameras that are sending now
 * @param onDone        called when the new camera has arrived, or on Cancel
 */
export function AddCamera({ accessToken, rolesSending, onDone }) {
  // Korey, 13 Dec: "Add camera is adding only close camera at every
  // point in time. No wide, or other camera options." The camera this
  // device becomes is chosen here: Main, Close or Side. One is chosen as
  // this opens (this phone is the main camera, so Close first) and it
  // changes only when the person changes it, never under a code that is
  // already on screen.
  const [role, setRole] = useState(() => firstCameraChoice(rolesSending, { mainHere: true }));
  const choices = cameraChoices(rolesSending);
  const shown = useRef(null);   // the unused code on screen: { id, role }
  const [pairing, setPairing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [left, setLeft] = useState(null);
  const [arrived, setArrived] = useState(false);

  const mint = useCallback(async () => {
    if (!role || !accessToken) return;
    setBusy(true); setError(null); setPairing(null);
    // A code for another camera is still on screen: withdraw it (the
    // code only, never a camera that has just used it).
    const old = shown.current;
    shown.current = null;
    if (old?.id && old.role !== role) api('/api/camfeed/pair', { method: 'POST', accessToken, body: { action: 'revoke', id: old.id, unused: true } }).catch(() => null);
    const r = await api('/api/camfeed/pair', { method: 'POST', accessToken, body: { action: 'invite', role, context: 'rehearsal' } }).catch(() => null);
    setBusy(false);
    const p = r?.data?.pairing || null;
    if (!r?.ok || !p?.code) { setError(r?.data?.error || 'We could not make a code. Try again.'); return; }
    shown.current = { id: p.id || null, role };
    setPairing(p);
  }, [role, accessToken]);

  useEffect(() => { mint(); }, [mint]);

  // A countdown that stops at the minute it was drawn tells an artist a
  // dead code is still good.
  useEffect(() => {
    if (!pairing?.expiresAt) { setLeft(null); return undefined; }
    const tick = () => setLeft(minutesLeft(pairing.expiresAt));
    tick();
    const t = setInterval(tick, 15000);
    return () => clearInterval(t);
  }, [pairing]);

  // The new camera's picture is in the room: say so, then go back.
  // The room names a Main camera 'main'; the pairing calls it 'wide'.
  const here = Boolean(role && pairing && (rolesSending || []).includes(role === 'wide' ? 'main' : role));
  useEffect(() => {
    if (!here) return undefined;
    setArrived(true);
    const t = setTimeout(onDone, 1400);
    return () => clearTimeout(t);
  }, [here, onDone]);

  if (!role) {
    return (
      <Panel testID="kit-add-full">
        <Text style={kitText.title}>Add a camera</Text>
        <Text style={kitText.body}>{CAMERAS_FULL_LINE}</Text>
        <Pill onPress={onDone} height={52} testID="kit-add-cancel">Back</Pill>
      </Panel>
    );
  }

  if (arrived) {
    return (
      <Panel testID="kit-add-arrived" style={{ alignItems: 'center' }}>
        <Mark mark="ok" size={44} />
        <Text style={[kitText.title, { textAlign: 'center' }]} accessibilityLiveRegion="polite">{cameraTitle(role)} connected</Text>
      </Panel>
    );
  }

  const dead = left === 0;
  const url = pairing?.code ? `${API_BASE}/cam/pair?code=${encodeURIComponent(pairing.code)}` : '';
  return (
    <Panel testID="kit-add-camera-panel">
      <View style={{ gap: 6 }}>
        <Text style={kitText.title}>Add a camera</Text>
        <Text style={kitText.body}>
          On the other phone, tablet or laptop, open Loudentify, choose <Text style={{ fontFamily: face.bold, fontWeight: '700' }}>Join as a camera</Text>, and scan this.
        </Text>
      </View>

      <View style={{ gap: 8 }}>
        <Text style={kitText.small}>WHICH CAMERA WILL IT BE</Text>
        <View style={{ flexDirection: 'row', gap: 8 }} accessibilityRole="radiogroup" testID="kit-add-choices">
          {choices.map((c) => (
            <Pill key={c.role} kind={role === c.role ? 'solid' : 'outline'} selected={role === c.role} disabled={c.taken || busy} height={48} style={{ flex: 1, opacity: c.taken ? 0.45 : 1 }}
              onPress={() => { if (role !== c.role) setRole(c.role); }} accessibilityLabel={c.taken ? `${c.title}, already connected` : c.title} testID={`kit-add-choice-${c.role}`}>
              {c.label}
            </Pill>
          ))}
        </View>
        <Text style={kitText.small} testID="kit-add-note">{choices.find((c) => c.role === role)?.note}{role === 'wide' ? ` ${MAIN_MOVES_LINE}` : ''}</Text>
      </View>

      {error ? (
        <>
          <Text style={[kitText.body, { color: color.orange }]} accessibilityRole="alert" testID="kit-add-error">{error}</Text>
          <Pill kind="go" onPress={mint} height={48} testID="kit-add-retry">Try again</Pill>
        </>
      ) : pairing?.code ? (
        <View style={{ alignItems: 'center', gap: 12 }}>
          <View style={{ padding: 12, borderRadius: 14, backgroundColor: color.white, opacity: dead ? 0.3 : 1 }} accessibilityLabel="Code to scan">
            <QRCode value={url} size={168} color={color.ink} backgroundColor={color.white} />
          </View>
          <Text style={kitText.small}>or type this on the other device</Text>
          <Text selectable style={{ fontFamily: face.bold, fontWeight: '700', fontSize: 34, letterSpacing: 4, color: color.porcelain }} testID="kit-add-code">{spacedCode(pairing.code)}</Text>
          {dead ? (
            <>
              <Text style={[kitText.body, { color: color.orange }]}>This code has run out.</Text>
              <Pill kind="go" onPress={mint} height={48} testID="kit-add-new">New code</Pill>
            </>
          ) : (
            <Text style={kitText.small} accessibilityLiveRegion="polite" testID="kit-add-waiting">
              Waiting for the other device. {left === null ? 'Good for a few minutes.' : left <= 1 ? 'Less than a minute left.' : `Good for ${left} more minutes.`}
            </Text>
          )}
        </View>
      ) : (
        <Text style={kitText.small}>{busy ? 'Making a code' : ''}</Text>
      )}

      <Text style={kitText.small}>That device becomes the {cameraTitle(role).toLowerCase()} and a camera only. All the settings stay here, on this one.</Text>
      <Pill onPress={onDone} height={52} testID="kit-add-cancel">Cancel</Pill>
    </Panel>
  );
}

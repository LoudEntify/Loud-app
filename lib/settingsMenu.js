// lib/settingsMenu.js — what Settings on the website lists, and for whom.
//
// Korey, 7 Dec 2026: "There should also be a settings navigation and
// button just like we have on the app, only that the web apps should be
// more robust and be able to manage connected device as well."
//
// The phone's hub (native/app/settings/index.js) has three groups: Your
// stage, Account money and safety, Help and legal. The website keeps the
// groups and the names. Two differences, both meant:
//   - Devices comes first and does more: this computer's camera, sound
//     card and speakers, and every paired device with its state. The
//     phone's Camera row is part of it: on a computer, which camera and
//     which sound card are the same kind of choice.
//   - Help and legal are real links here. On the phone they are drawn and
//     do not move, because those pages are on the website.
//
// "Your stage" is for artists only. A viewer has no cameras and no
// director, and the routes behind those rows answer a viewer with a 403.
//
// Pure, so it is tested without a browser (tests/settings-menu.test.mjs),
// and that test checks every address here has a page.

export const SETTINGS_SECTIONS = Object.freeze([
  { key: 'stage', title: 'Your stage', hint: 'Saved once, applied when every show starts', artistOnly: true, rows: [
    { key: 'devices', title: 'Devices', hint: 'This computer and every paired camera', href: '/settings/devices' },
    { key: 'audio', title: 'Audio', hint: 'Your vocal settings, the same ones as on your phone', href: '/settings/audio' },
    { key: 'direction', title: 'Direction', hint: 'How the director cuts your show', href: '/settings/direction' },
    { key: 'kit', title: 'Kit Check', hint: 'Camera, microphone, backing track and earphones', href: '/artist/kit-check' },
    { key: 'youtube', title: 'YouTube', hint: 'The channel your shows go out on', href: '/settings/account#youtube' },
  ] },
  { key: 'account', title: 'Account, money and safety', rows: [
    { key: 'account', title: 'Account', hint: 'Your name, photo, music and account type', href: '/settings/account' },
    { key: 'wallet', title: 'Wallet', artistTitle: 'Wallet and payouts', hint: 'Tokens and what you have earned', href: '/wallet' },
    { key: 'notifications', title: 'Notifications', hint: 'What we have told you', href: '/notifications' },
    { key: 'privacy', title: 'Privacy and safety', hint: 'Your data, where you are signed in, closing your account', href: '/settings/account#your-data' },
  ] },
  { key: 'help', title: 'Help and legal', rows: [
    { key: 'help', title: 'Help centre', href: '/help' },
    { key: 'terms', title: 'Terms and Conditions', href: '/legal/terms' },
    { key: 'guidelines', title: 'Community Guidelines', href: '/legal/community-guidelines' },
    { key: 'privacy-policy', title: 'Privacy policy', href: '/privacy' },
  ] },
]);

/** The groups one person sees. */
export function settingsSections({ artist = false } = {}) {
  return SETTINGS_SECTIONS.filter((s) => artist || !s.artistOnly).map((s) => ({
    key: s.key, title: s.title, hint: s.hint || null,
    rows: s.rows.map((r) => ({ key: r.key, title: artist && r.artistTitle ? r.artistTitle : r.title, hint: r.hint || null, href: r.href })),
  }));
}

/** Every address the hub can send someone to, without the part after #. */
export const settingsPaths = () => [...new Set(SETTINGS_SECTIONS.flatMap((s) => s.rows.map((r) => r.href.split('#')[0])))];

/** What a row says on its right, from what was read. Nothing when it was not read: a blank is honest, a guess is not. */
export function rowValue(key, { devices = null, autoDirector = null, audio = null } = {}) {
  if (key === 'devices') return devices || '';
  if (key === 'audio') return audio || '';
  if (key === 'direction') return autoDirector == null ? '' : (autoDirector ? 'Auto' : 'Manual cuts only');
  return '';
}

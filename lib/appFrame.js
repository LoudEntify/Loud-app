// lib/appFrame.js — which frame a screen inside the app sits in.
//
// 7 Dec 2026, Korey: the look and function of loudentify.app on every
// staging page. On the live site every page behind sign-in sits under its
// navigation bar with its sidebar down the left (components/PageShell.jsx
// there). Staging's app screens had a tab bar of their own instead:
// Discover, Live, Create, Profile, along the bottom on a phone and the top
// on a computer. They now take the live site's frame.
//
// Three kinds of screen:
//   framed     the live navigation bar and sidebar round the screen. Every
//              ordinary screen: Discover, Live, Search, Profile, Wallet,
//              booking, earnings, insights, settings.
//   bare       no bar, no sidebar, the live look. A flow that is finished
//              before anything else is done: onboarding, accepting an
//              invitation. Navigation there is a way out of the flow.
//   immersive  the whole window, untouched by this piece: the show
//              screen, the console, the controller, Kit Check. They are a
//              camera or a player from edge to edge, and they are rebuilt
//              for the browser in pieces 4 to 6.
//
// Pure, so it is tested without a browser (tests/app-frame.test.mjs).

export const FRAMES = Object.freeze(['framed', 'bare', 'immersive']);

// What a screen passes to ViewerShell decides its frame. `tabs` kept its
// name from the tab bar: it means "this screen has the app's navigation".
export function frameOf({ variant = 'light', tabs = true } = {}) {
  if (tabs) return 'framed';
  return variant === 'dark' ? 'immersive' : 'bare';
}

// Which sidebar item is lit for a path. The keys are the live sidebar's
// own (components/Sidebar.jsx): dashboard, discover, live, schedule,
// profile, notifications, wallet; and settings, which staging adds.
const SIDEBAR_KEYS = [
  ['/discover', 'discover'], ['/search', 'discover'], ['/u', 'discover'],
  ['/live', 'live'],
  ['/artist/create', 'schedule'], ['/artist/schedule', 'schedule'], ['/artist/post-show', 'schedule'], ['/artist/clips', 'schedule'],
  ['/artist/earnings', 'wallet'], ['/wallet', 'wallet'],
  ['/profile', 'profile'], ['/artist/insights', 'profile'],
  ['/settings', 'settings'],
  ['/notifications', 'notifications'], ['/messages', 'notifications'],
  ['/dashboard', 'dashboard'],
];

export function sidebarKeyFor(path) {
  const p = String(path || '').split('?')[0];
  for (const [prefix, key] of SIDEBAR_KEYS) if (p === prefix || p.startsWith(`${prefix}/`)) return key;
  return '';   // nothing lit: better than lighting the wrong door
}

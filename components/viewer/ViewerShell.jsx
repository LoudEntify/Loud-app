'use client';
// components/viewer/ViewerShell.jsx — the frame around every screen inside
// the app: the stylesheet, the navigation, the offline bar and the cookie
// banner.
//
// 7 Dec 2026: the navigation is the live site's. An ordinary screen sits
// under the live navigation bar with the live sidebar down the left, as
// every signed-in page does on loudentify.app; the tab bar these screens
// had (Discover, Live, Create, Profile) is gone. lib/appFrame.js says
// which screens are framed, which are bare, and which are left as the
// whole window (the show screen, console, controller and Kit Check).
import { usePathname } from 'next/navigation';
import '../../app/viewer.css';
import '../reactions.css';   // the sidebar and the page shell are styled there
import Navbar from '../Navbar';
import Sidebar from '../Sidebar';
import CookieBanner from './CookieBanner';
import SeaLife from './SeaLife';
import { OfflineBar } from './States';
import { frameOf, sidebarKeyFor } from '../../lib/appFrame';

// `live` is for an immersive screen that has been rebuilt for the browser
// and takes the live look while staying the whole window (Kit Check, 7
// Dec). The others keep their own look until they are rebuilt too.
export default function ViewerShell({ children, variant = 'light', tabs = true, cookieBanner = true, className = '', live = false }) {
  const path = usePathname() || '';
  const frame = frameOf({ variant, tabs });
  const tone = variant === 'dark' ? 'v-dark' : 'v-light';
  const porcelain = path.startsWith('/settings') ? 'v-porcelain' : '';
  // No sea over a player: YouTube's terms forbid anything drawn on theirs.
  const sea = !/^\/(discover|show|watch)(\/|$)/.test(path);

  if (frame === 'immersive' && live) {
    return (
      <>
        <div className={`v-root v-live v-dark ${className}`} data-frame="immersive">
          <OfflineBar />
          {children}
        </div>
        {/* Beside the screen, as on a framed one: the look's dark styles
            must not reach the banner's own light card. */}
        {cookieBanner && <CookieBanner edge />}
      </>
    );
  }

  if (frame === 'immersive') {
    return (
      <div className={`v-root v-dark ${className}`}>
        <OfflineBar />
        {children}
        {/* The floating banner never appears on the show screen: it would sit over
            the player. There, consent for the embed is asked INSIDE the player's
            box (PlayerFrame) and analytics stays off until the banner is answered
            on another screen. */}
        {cookieBanner && <CookieBanner />}
      </div>
    );
  }

  const screen = (
    <div className={`v-root v-live ${tone} ${porcelain} ${className}`} data-frame={frame}>
      <OfflineBar />
      {sea && <SeaLife light={Boolean(porcelain)} />}
      {children}
    </div>
  );
  return (
    <>
      {frame === 'framed' ? (
        <>
          <Navbar />
          <div className="page-shell page-shell--with-navbar v-shell">
            <Sidebar active={sidebarKeyFor(path)} />
            <main id="main" className="page-shell-main">{screen}</main>
          </div>
        </>
      ) : screen}
      {/* Outside the screen, so the screen's dark styles cannot reach the
          banner's own (it is a light card), and at the bottom edge: there
          is no tab bar under it any more. */}
      {cookieBanner && <CookieBanner edge />}
    </>
  );
}

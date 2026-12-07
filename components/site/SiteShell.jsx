// components/site/SiteShell.jsx — the frame around the website's own pages
// (What's on, For artists, For fans, Pricing, About, Help, Contact, Get the
// app, the legal pages and a show's share page).
//
// 7 Dec 2026: the header and footer are the live site's own components,
// the same two the homepage uses, placed the same way (beside the page,
// not inside it), so they are drawn identically on every page. Before,
// these pages had a light header of their own with a different menu.
// The navigation's links are the live site's (Discover, The Experience,
// For Artists, Sign In or Open Studio, Join Early Access); the pages in
// this frame are reached from the footer, which lists every one of them.
//
// No 'use client': the frame has no state. Navbar and CookieBanner are
// client components and bring their own.
import '../../app/viewer.css';
import '../../app/site.css';
import Navbar from '../Navbar';
import Footer from '../Footer';
import CookieBanner from '../viewer/CookieBanner';

export default function SiteShell({ children, animate = false }) {
  return (
    <>
      <a href="#main" className="w-skip">Skip to content</a>
      <Navbar />
      <div className={`w-root ${animate ? 'w-anim' : ''}`}>
        <main id="main" className="w-wrap w-page">{children}</main>
      </div>
      <Footer />
      {/* Outside the page, as on the homepage: a page's stylesheet must not
          restyle the banner's buttons. */}
      <CookieBanner edge />
    </>
  );
}

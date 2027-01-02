'use client';
// The faint sea behind the app (Korey, 2 Jan 2027), the Loudentify whale
// the largest thing in it. Decoration only: hidden from a screen reader and
// it takes no presses. Never drawn over a player.
const Fish = () => (
  <svg viewBox="0 0 64 32" fill="currentColor"><path d="M4 16C14 2 36 2 46 16 36 30 14 30 4 16Zm40 0 18-11v22Z" /></svg>
);

export default function SeaLife({ light = false }) {
  return (
    <div className="v-sea" aria-hidden="true" data-testid="sea-life">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={light ? '/logo/whale.png' : '/logo/whale-light.png'} alt="" decoding="async" />
      <Fish /><Fish /><Fish />
    </div>
  );
}

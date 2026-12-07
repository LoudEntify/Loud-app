import { Suspense } from "react";
import Waitlist from "../../components/Waitlist";
import Navbar from "../../components/Navbar";
import Footer from "../../components/Footer";

export const metadata = {
  title: "Early Access | Loudentify",
  description:
    "Join the Loudentify waitlist for our January 2027 launch.",
};

// The live site's page (app/early-access/page.js on `main`), with one
// change: the form sits inside <main>. On the live site the page has
// no main landmark, so a screen reader's "skip to the main part" has
// nowhere to go (PRD row 175). Nothing about how it looks changes.
export default function EarlyAccessPage() {
  return (
    <>
      <Navbar />

      <main>
      <Suspense
        fallback={
          <div
            style={{
              minHeight: "100vh",
              display: "grid",
              placeItems: "center",
              background: "#011627",
              color: "#fdfffc",
            }}
          >
            Loading Loudentify...
          </div>
        }
      >
        <Waitlist />
      </Suspense>
      </main>

      <Footer />
    </>
  );
}
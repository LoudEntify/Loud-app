import { Suspense } from 'react';
import ProgramFeedPage from '../../../components/ProgramFeedPage';

export const metadata = {
  title: 'Programme · Loudentify',
  description: 'The show as viewers see it: the page LiveKit\'s recorder loads to compose the final product',
  robots: { index: false, follow: false },
};

export default function ProgramFeedRoute() {
  return (
    <main>
      {/* useSearchParams() (inside ProgramFeedPage) requires a Suspense
          boundary in the app router, or the build fails. */}
      <Suspense fallback={null}>
        <ProgramFeedPage />
      </Suspense>
    </main>
  );
}

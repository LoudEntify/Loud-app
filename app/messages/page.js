import MessageThread from '../../components/MessageThread';
import PageShell from '../../components/PageShell';

export const metadata = {
  title: 'Messages · Loudentify',
  description: 'Your conversations',
};

export default function MessagesPage({ searchParams }) {
  return (
    <PageShell active="notifications">
      <MessageThread withId={typeof searchParams?.with === 'string' ? searchParams.with : null} />
    </PageShell>
  );
}

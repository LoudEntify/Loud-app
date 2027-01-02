import MessageThread from '../../components/MessageThread';
import ViewerShell from '../../components/viewer/ViewerShell';

export const metadata = {
  title: 'Messages · Loudentify',
  description: 'Your conversations',
};

export default function MessagesPage({ searchParams }) {
  return (
    <ViewerShell>
      <MessageThread withId={typeof searchParams?.with === 'string' ? searchParams.with : null} />
    </ViewerShell>
  );
}

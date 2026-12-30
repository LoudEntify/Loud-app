import ViewerShell from '../../../../components/viewer/ViewerShell';
import GroupGuestScreen from '../../../../components/artist/GroupGuestScreen';
export const metadata = { title: 'Group show · Loudentify' };
// An invited artist's own screen for a group show (docs/GROUP_SHOW.md).
// The host uses the studio board at /artist/console/:id.
export default function Page({ params }) { return <ViewerShell variant="dark" tabs={false} cookieBanner={false}><GroupGuestScreen showId={params.id} /></ViewerShell>; }

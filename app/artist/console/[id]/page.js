import ViewerShell from '../../../../components/viewer/ViewerShell';
import StudioEntry from '../../../../components/artist/StudioEntry';
export const metadata = { title: 'Studio · Loudentify' };
// The studio. A solo show opens the controller's board; a Versus show
// opens the console (components/artist/StudioEntry.jsx says why).
export default function Page({ params }) { return <ViewerShell variant="dark" tabs={false} cookieBanner={false}><StudioEntry showId={params.id} /></ViewerShell>; }

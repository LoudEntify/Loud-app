import ViewerShell from '../../../../components/viewer/ViewerShell';
import ControlScreen from '../../../../components/artist/ControlScreen';
export const metadata = { title: 'Controller · Loudentify' };
// The controller: what viewers see, every camera, and a preview of the
// one picked with its look, on one page (components/artist/ControlScreen.jsx).
export default function Page({ params }) { return <ViewerShell variant="dark" tabs={false} cookieBanner={false}><ControlScreen showId={params.id} /></ViewerShell>; }

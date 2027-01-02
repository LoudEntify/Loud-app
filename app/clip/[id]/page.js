import { createClient } from '@supabase/supabase-js';
import WatchClip from '../../../components/WatchClip';
import ViewerShell from '../../../components/viewer/ViewerShell';

// A shared clip. The title card is read with the anon key, which shows
// only clips an artist has made public; the video address is asked for by
// the page itself.
export async function generateMetadata({ params }) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  let title = 'Clip · Loudentify';
  if (url && key) {
    try {
      const { data } = await createClient(url, key).from('clips').select('title').eq('id', params.id).eq('visibility', 'public').maybeSingle();
      if (data) title = `${data.title} · Loudentify`;
    } catch { /* the plain title */ }
  }
  return { title, openGraph: { title, type: 'video.other', siteName: 'Loudentify' } };
}

export default function ClipPage({ params }) {
  return <ViewerShell><WatchClip clipId={params.id} /></ViewerShell>;
}

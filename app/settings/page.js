// app/settings/page.js — Settings: the hub (lib/settingsMenu.js).
//
// The pilot's account form lived at this address until 7 Dec 2026. It is
// now at /settings/account. YouTube sends an artist back here after they
// connect a channel (lib/youtube/oauth.js RETURN_TO), with the result in
// the address, so that visit is passed on to the page that shows it.
import { redirect } from 'next/navigation';
import ViewerShell from '../../components/viewer/ViewerShell';
import SettingsHubScreen from '../../components/settings/SettingsHubScreen';

export const metadata = { title: 'Settings · Loudentify', description: 'Your stage, your account and your devices' };

export default function SettingsPage({ searchParams }) {
  const yt = searchParams?.youtube;
  if (yt === 'connected' || yt === 'error') redirect(`/settings/account?youtube=${yt}`);
  return <ViewerShell><SettingsHubScreen /></ViewerShell>;
}

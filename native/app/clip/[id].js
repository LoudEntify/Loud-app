// A shared clip link (loudentify.app/clip/<id>) opened in the app.
import { Redirect, useLocalSearchParams } from 'expo-router';

export default function SharedClip() {
  const { id } = useLocalSearchParams();
  return <Redirect href={`/recording/${id}?kind=clip`} />;
}

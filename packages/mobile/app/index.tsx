import { sessionsBenchEnabled } from '../gallery/sessions-probe';
import { Redirect } from 'expo-router';

export default function Index() {
  if (sessionsBenchEnabled) return <Redirect href="/gallery/sessions-bench" />;
  return <Redirect href="/(tabs)/sessions" />;
}

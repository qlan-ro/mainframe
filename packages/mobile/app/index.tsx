import { sessionsBenchEnabled } from '../gallery/sessions-probe';
import { transcriptBenchEnabled } from '../gallery/transcript-bench/probe';
import { Redirect } from 'expo-router';

export default function Index() {
  if (transcriptBenchEnabled && sessionsBenchEnabled) return <Redirect href="/gallery/sessions-bench" />;
  if (transcriptBenchEnabled) return <Redirect href="/gallery/transcript-bench" />;
  return <Redirect href="/(tabs)/sessions" />;
}

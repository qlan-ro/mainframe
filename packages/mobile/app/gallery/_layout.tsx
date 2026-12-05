import { transcriptBenchEnabled } from '../../gallery/transcript-bench/probe';
import { Stack } from 'expo-router';

export default function GalleryLayout() {
  if (!__DEV__ && !transcriptBenchEnabled) return null;

  return <Stack screenOptions={{ headerShown: false }} />;
}

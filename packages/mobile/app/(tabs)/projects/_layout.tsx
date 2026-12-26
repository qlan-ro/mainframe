import { useSharedDirectoryPolling } from '../../../hooks/useSharedBots';
import { Stack } from 'expo-router';

export const unstable_settings = { initialRouteName: 'index' };

export default function ProjectsLayout() {
  useSharedDirectoryPolling();
  return <Stack screenOptions={{ headerShown: false }} />;
}

import { Stack } from 'expo-router';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT } from '../theme/tokens';

export function RootStack() {
  const theme = useUniwind().theme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: theme.windowBg },
        // iOS takes the style from the top screen; left unset, it follows the iOS appearance, not the app theme.
        statusBarStyle: theme.statusLight ? 'light' : 'dark',
      }}
    >
      <Stack.Screen name="welcome" />
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="chat/[chatId]" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="run/[runId]" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="settings" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="sandbox" options={{ animation: 'slide_from_right' }} />
    </Stack>
  );
}

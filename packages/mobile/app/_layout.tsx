import { TranscriptContainer } from '../components/chat/embed/TranscriptHost';
import { transcriptEmbedEnabled } from '../lib/transcript-bridge';
import '../global.css';
import { transcriptBenchEnabled } from '../gallery/transcript-bench/probe';
import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { colorScheme, useColorScheme } from 'nativewind';
import { StatusBar } from 'react-native';
import { MV_DARK, MV_LIGHT } from '../theme/tokens';
import { getAuthToken, getDaemonUrl, subscribeUnauthorized } from '../lib/auth';
import { router } from 'expo-router';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet';
import { registerForPushNotifications, setupNotificationHandlers } from '../lib/notifications';
import { useAppInit } from '../hooks/useAppInit';
import { ConnectionOverlay } from '../components/ConnectionOverlay';
import { ToastHost } from '../components/ui/toast';
import { settingsHydrated, useSettingsStore } from '../store/settings';

export default function RootLayout() {
  return transcriptBenchEnabled ? (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <BottomSheetModalProvider>
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="chat/[chatId]" options={{ animation: 'slide_from_right' }} />
        </Stack>
      </BottomSheetModalProvider>
    </GestureHandlerRootView>
  ) : (
    <ConnectedLayout />
  );
}

function ConnectedLayout() {
  const scheme = useColorScheme().colorScheme;
  const theme = scheme === 'dark' ? MV_DARK : MV_LIGHT;
  const [ready, setReady] = useState(false);
  const appearance = useSettingsStore((s) => s.appearance);

  const sharedTranscript = useSettingsStore((s) => s.sharedTranscript);

  useAppInit();

  useEffect(() => {
    colorScheme.set(appearance);
  }, [appearance]);

  useEffect(() => {
    (async () => {
      const token = await getAuthToken();
      const url = await getDaemonUrl();
      await settingsHydrated;
      if (!token || !url) {
        router.replace('/welcome');
      } else {
        registerForPushNotifications().catch((e) => console.warn('[push] Registration failed:', e));
      }
      setReady(true);
    })();

    const cleanup = setupNotificationHandlers();
    return cleanup;
  }, []);

  useEffect(() => {
    return subscribeUnauthorized(() => {
      router.replace('/welcome');
    });
  }, []);

  if (!ready) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      {/*
        Sheets portal into this provider's host, which renders after every child — so they
        sit above the tab bar, the screens, and the connection overlay. The overlay opens
        sheets of its own, so it has to be inside the provider too.
      */}
      <BottomSheetModalProvider>
        <StatusBar barStyle={theme.statusLight ? 'light-content' : 'dark-content'} />
        <TranscriptContainer enabled={transcriptEmbedEnabled && sharedTranscript}>
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.windowBg } }}>
            <Stack.Screen name="welcome" />
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="chat/[chatId]" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="settings" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="sandbox" options={{ animation: 'slide_from_right' }} />
          </Stack>
        </TranscriptContainer>
        <ConnectionOverlay />
        <ToastHost />
      </BottomSheetModalProvider>
    </GestureHandlerRootView>
  );
}

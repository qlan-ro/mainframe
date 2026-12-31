import { sessionsBenchEnabled } from '../gallery/sessions-probe';
import { TranscriptContainer } from '../components/chat/embed/TranscriptHost';
// Loaded at launch, so that a sign-out from any screen drops what is saved.
import '../lib/shared-bots/drafts';
import '../global.css';
import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Uniwind } from 'uniwind';
import { useInvitationLink } from '../lib/cloud/invitation';
import { restoreCloud } from '../lib/cloud/sign-in';
import { getAuthToken, getDaemonUrl, subscribeUnauthorized } from '../lib/auth';
import { router } from 'expo-router';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet';
import { setupNotificationHandlers } from '../lib/notifications';
import { useAppInit } from '../hooks/useAppInit';
import { useLoadBots } from '../lib/bot-names';
import { ScannedWorker } from '../components/daemon/ScannedWorker';
import { usePairLink } from '../lib/pair-link';
import { ConnectionOverlay } from '../components/ConnectionOverlay';
import { ThemedStatusBar } from '../components/ThemedStatusBar';
import { RootStack } from '../components/RootStack';
import { ArchiveWorktreeSheet } from '../components/sessions/ArchiveWorktreeSheet';
import { ToastHost } from '../components/ui/toast';
import { VoiceHost } from '../components/voice/VoiceHost';
import { settingsHydrated, useSettingsStore } from '../store/settings';

export default function RootLayout() {
  if (sessionsBenchEnabled) {
    return (
      <GestureHandlerRootView style={{ flex: 1 }}>
        <BottomSheetModalProvider>
          <Stack screenOptions={{ headerShown: false }} />
        </BottomSheetModalProvider>
      </GestureHandlerRootView>
    );
  }
  return <ConnectedLayout />;
}

function BotNames() {
  useLoadBots();
  return null;
}

function ConnectedLayout() {
  const [ready, setReady] = useState(false);
  const appearance = useSettingsStore((s) => s.appearance);

  useAppInit();

  useEffect(() => {
    Uniwind.setTheme(appearance);
  }, [appearance]);

  useEffect(() => {
    (async () => {
      const token = await getAuthToken();
      const url = await getDaemonUrl();
      await settingsHydrated;
      const usesCloud = await restoreCloud();
      // Shared projects and invitations need no paired worker.
      if (usePairLink.getState().scan !== undefined) router.replace('/(tabs)/settings');
      else if (useInvitationLink.getState().link) router.replace('/invite');
      else if (!token || !url) router.replace(usesCloud ? '/(tabs)/projects' : '/welcome');
      setReady(true);
    })();
  }, []);

  useEffect(() => (ready ? setupNotificationHandlers() : undefined), [ready]);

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
        <ThemedStatusBar />
        <BotNames />
        <TranscriptContainer>
          <RootStack />
        </TranscriptContainer>
        <VoiceHost />
        <ArchiveWorktreeSheet />
        <ConnectionOverlay />
        <ScannedWorker />
      </BottomSheetModalProvider>
      {/* After the sheets, so that what a sheet reports isn't said behind it. */}
      <ToastHost />
    </GestureHandlerRootView>
  );
}

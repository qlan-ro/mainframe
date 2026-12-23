import { useEffect } from 'react';
import { useSegments } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCloudAccount } from '../../lib/cloud/account';
import { useVoiceUi, voiceEngine } from '../../lib/voice/voice-session';
import { useServersStore } from '../../store/servers';
import { VoiceBar } from './VoiceBar';
import { VoiceSetupSheet } from './VoiceSetupSheet';

/** Above the floating tab bar. */
const TAB_BAR = 64;

/** Voice may not outlive the pairing or the sign-in it runs on. */
function useEndWithAccess() {
  useEffect(() => {
    const stopServers = useServersStore.subscribe(({ servers, disconnected }) => {
      const id = useVoiceUi.getState().subject?.workerId;
      if (id && (disconnected.includes(id) || !servers.some((server) => server.id === id))) void voiceEngine.end();
    });
    const stopAccount = useCloudAccount.subscribe((next, previous) => {
      if (next.account !== previous.account && useVoiceUi.getState().subject?.shared) void voiceEngine.end();
    });
    return () => {
      stopServers();
      stopAccount();
    };
  }, []);
}

export const useVoiceBarBottom = (tabs: boolean) => Math.max(useSafeAreaInsets().bottom, 10) + (tabs ? TAB_BAR : 0);

/** Voice outside its chat: the bar and the first-use sheet. */
export function VoiceHost() {
  const bottom = useVoiceBarBottom(useSegments()[0] === '(tabs)');
  useEndWithAccess();
  return (
    <>
      <VoiceBar bottom={bottom} />
      <VoiceSetupSheet />
    </>
  );
}

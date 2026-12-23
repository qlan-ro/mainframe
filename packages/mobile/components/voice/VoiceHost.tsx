import { useEffect } from 'react';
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

/** Voice outside its chat: the bar and the first-use sheet. */
export function VoiceHost() {
  const insets = useSafeAreaInsets();
  useEndWithAccess();
  return (
    <>
      <VoiceBar bottom={Math.max(insets.bottom, 10) + TAB_BAR} />
      <VoiceSetupSheet />
    </>
  );
}

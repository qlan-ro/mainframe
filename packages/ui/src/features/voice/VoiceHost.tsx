import { useEffect } from 'react';
import { subscribeActiveDaemon, getActiveDaemon } from '@/lib/daemon/active-daemon';
import { loadOnOpen, usePreload } from '@/lib/load-on-open';
import { mfToast } from '@/lib/toast';
import { useCloudAccount } from '@/features/cloud/account';
import { useHoldConversation } from '@/features/workspace-chat/mounted-conversations';
import { useVoiceSnapshot, useVoiceUi, voiceEngine } from './voice-session';
import { VoiceBar } from './VoiceBar';
import { ENDINGS } from './voice-view';

export const VoiceSetupDialog = loadOnOpen(
  () => import('./VoiceSetupDialog').then((m) => m.VoiceSetupDialog),
  () => useVoiceUi.setState({ setup: null }),
);

/** Keeps the chat's controller while voice needs it, also when the chat is off screen and idle. */
function HoldChat({ chatId }: { chatId: string }) {
  useHoldConversation(chatId);
  return null;
}

/** A switch to another worker drops every chat of this one. */
function useEndOnWorkerSwitch() {
  useEffect(() => {
    const { id } = getActiveDaemon();
    return subscribeActiveDaemon((next) => {
      if (next.id !== id) void voiceEngine.end();
    });
  }, []);
}

/** A shared bot answers only the account that asked. */
function useEndOnSignOut() {
  useEffect(
    () =>
      useCloudAccount.subscribe((next, previous) => {
        if (next.account !== previous.account && useVoiceUi.getState().subject?.shared) void voiceEngine.end();
      }),
    [],
  );
}

/** Voice outside its chat: the bar, the first-use dialog, and why a session ended. */
export function VoiceHost() {
  const { phase, targetId, ended } = useVoiceSnapshot();
  const setup = useVoiceUi((s) => s.setup);
  const shared = useVoiceUi((s) => s.subject?.shared);
  useEndOnWorkerSwitch();
  useEndOnSignOut();
  usePreload(VoiceSetupDialog);
  useEffect(() => {
    if (!ended || ended === 'replaced') return;
    const { title, description } = ENDINGS[ended];
    mfToast.info(title, { description });
  }, [ended]);
  return (
    <>
      {phase !== 'off' && targetId && !shared && <HoldChat key={targetId} chatId={targetId} />}
      <VoiceBar />
      {setup && <VoiceSetupDialog key={setup.reason} {...setup} />}
    </>
  );
}

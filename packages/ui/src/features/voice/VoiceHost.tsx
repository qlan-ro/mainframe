import { useEffect } from 'react';
import { subscribeActiveDaemon, getActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import { useHoldConversation } from '@/features/workspace-chat/mounted-conversations';
import { useVoiceSnapshot, useVoiceUi, voiceEngine } from './voice-session';
import { VoiceBar } from './VoiceBar';
import { VoiceSetupDialog } from './VoiceSetupDialog';
import { ENDINGS } from './voice-view';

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

/** Voice outside its chat: the bar, the first-use dialog, and why a session ended. */
export function VoiceHost() {
  const { phase, targetId, ended } = useVoiceSnapshot();
  const setup = useVoiceUi((s) => s.setup);
  useEndOnWorkerSwitch();
  useEffect(() => {
    if (!ended || ended === 'replaced') return;
    const { title, description } = ENDINGS[ended];
    mfToast.info(title, { description });
  }, [ended]);
  return (
    <>
      {phase !== 'off' && targetId && <HoldChat key={targetId} chatId={targetId} />}
      <VoiceBar />
      {setup && <VoiceSetupDialog key={setup.reason} {...setup} />}
    </>
  );
}

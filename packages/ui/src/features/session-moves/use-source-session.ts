import { useEffect } from 'react';
import { useDaemonPort } from '../sessions/runtime/daemon-port-context';
import { useChatController } from '../sessions/runtime/use-chat-controller';
import { moveSource, type MoveSource } from './rows';

/** Reads the chat being handed off as it is now; throws when it can't go. */
export function useSourceSession(chatId: string, title?: string): () => MoveSource {
  const ctrl = useChatController(chatId, useDaemonPort());
  useEffect(() => {
    const release = ctrl.holdActive();
    const live = ctrl.subscribeLive();
    void ctrl.load().catch(() => undefined);
    return () => {
      live();
      release();
    };
  }, [ctrl]);
  return () => moveSource(ctrl.getState(), chatId, title);
}

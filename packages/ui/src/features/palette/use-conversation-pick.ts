import { useEffect } from 'react';
import { create } from 'zustand';
import { useAui } from '@assistant-ui/react';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { errorMessage } from '@/lib/error-message';
import { mfToast } from '@/lib/toast';
import { useFindInChatStore } from '../chat/find/find-in-chat-store';
import { useSwitchToWorker } from '../daemon/use-switch-to-worker';
import { takeTurn } from '../sessions/navigation-turn';
import { useActiveIdentity } from '../sessions/use-active-identity';

interface Pick {
  worker: string;
  id: string;
  term: string;
  current: () => boolean;
}
const usePick = create<{ pick: Pick | null }>(() => ({ pick: null }));

export function useConversationPick(showChat: () => void) {
  const switchWorker = useSwitchToWorker();
  return async (worker: string, id: string, term: string) => {
    const current = takeTurn();
    try {
      if (getActiveDaemon().id !== worker) await switchWorker(worker, current);
      if (!current()) return;
      if (getActiveDaemon().id !== worker) throw new Error('The worker didn’t answer.');
      showChat();
      usePick.setState({ pick: { worker, id, term, current } });
    } catch (error) {
      if (current()) mfToast.error('Couldn’t open the session', { description: errorMessage(error) });
    }
  };
}

export function PendingPick() {
  const { chatId } = useActiveIdentity();
  const aui = useAui();
  const pick = usePick((s) => s.pick);
  useEffect(() => {
    if (!pick || !pick.current() || pick.worker !== getActiveDaemon().id) return;
    if (chatId !== pick.id) {
      aui.threads.switchToThread(pick.id);
      return;
    }
    usePick.setState({ pick: null });
    const find = useFindInChatStore.getState();
    find.close();
    find.replay(pick.term, Number.MAX_SAFE_INTEGER);
  }, [pick, chatId, aui]);
  return null;
}
export function usePendingPick() {
  return usePick((s) => !!s.pick);
}

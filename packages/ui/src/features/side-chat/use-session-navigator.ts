import { useEffect } from 'react';
import { useAui } from '@assistant-ui/react';
import { getChat } from '@/lib/api/chats';
import { setSessionNavigator } from '@/lib/session-nav';
import { endOpening, takeTurn } from '../sessions/navigation-turn';
import { navigateToSession } from './navigate-to-session';

/** Lets code outside the tree open a chat by its ID. A caller that already holds a turn keeps it while the chat is read. */
export function useSessionNavigator(port: number): void {
  const { threads } = useAui();
  useEffect(() => {
    /** assistant-ui resolves a switch that a later one overtook, so what is open is read afterwards. */
    async function switchToThread(id: string) {
      await threads.switchToThread(id);
      const open = threads.__internal_getAssistantRuntime?.().threads.mainItem.getState();
      return open?.id === id || open?.remoteId === id;
    }
    setSessionNavigator(async (chatId, isCurrent = takeTurn()) => {
      const shown = await navigateToSession(chatId, { isCurrent, switchToThread, getChat: (id) => getChat(port, id) });
      if (isCurrent()) endOpening();
      return shown;
    });
    return () => setSessionNavigator(null);
  }, [threads, port]);
}

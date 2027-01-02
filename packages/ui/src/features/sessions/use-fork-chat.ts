/**
 * useForkChat — the Fork action's single daemon call + hand-off (todo #343),
 * also used by "Fork from here" on an assistant turn.
 *
 * On success the fork opens as a workspace tab beside the conversation that was
 * on screen when it was asked for, which stays where it is (W9). It is a session
 * like any other, so the sidebar lists it and its tab can move it into the chat
 * column. With no conversation to stand beside (a draft), it opens in the column
 * instead, unless the user has left the draft since.
 *
 * The fork is read at once so the list picks it up promptly; until
 * it does, the tab says it is opening.
 *
 * On failure a toast gives the daemon's own message as the reason, and nothing
 * else happens.
 *
 * Returns a Promise so callers (and tests) can await settlement; menu
 * `onSelect` handlers ignore it under TypeScript's void-return compatibility.
 */
import { NativeSessionNavigation } from '@/features/chat/thread/native-session-navigation';
import { useCallback, useContext } from 'react';
import { useAui } from '@assistant-ui/react';
import { forkChat } from '@/lib/api/chats';
import { errorMessage } from '@/lib/error-message';
import { mfToast } from '@/lib/toast';
import { isDraftThread } from '@/features/workspace-chat/open-session';
import { openLateChat } from '@/features/workspace-chat/late-chat';
import { openChatTab } from '@/features/workspace-chat/conversation-tabs';
import { useLayoutStore } from '@/store/layout';
import { takeTurn } from './navigation-turn';
import { refreshChats } from './ws/refresh-chats';
import { useDaemonPort } from './runtime/daemon-port-context';

/** Fork immediately before one sent user message. */
export interface ForkFromMessage {
  fromMessageId: string;
}

export type ForkChatFn = (chatId: string, from?: ForkFromMessage) => Promise<void>;

export function useForkChat(): ForkChatFn {
  const port = useDaemonPort();
  const aui = useAui();
  const openNative = useContext(NativeSessionNavigation);

  return useCallback(
    async (chatId: string, from?: ForkFromMessage) => {
      try {
        const { mainThreadId, threadItems } = aui.threads.getState();
        const beside = mainThreadId != null && !isDraftThread(threadItems, mainThreadId);
        const sessionId = useLayoutStore.getState().activeSessionId;
        const request =
          from == null ? forkChat(port, chatId) : forkChat(port, chatId, { fromMessageId: from.fromMessageId });
        const { chat, takesFocus } = await openLateChat(aui.threads, mainThreadId, request);
        if (openNative) {
          openNative(chat.id, 'fork');
          return;
        }
        if (beside) {
          const fork = { chatId: chat.id, role: 'fork' as const, title: chat.title ?? 'Fork' };
          openChatTab(fork, sessionId, takesFocus ? undefined : { suppressComposerAutofocus: true });
        } else if (takesFocus) {
          takeTurn();
          aui.threads.switchToThread(chat.id);
        }
        void refreshChats(aui.threads, [chat.id]);
      } catch (err) {
        mfToast.error('Couldn’t fork the session', { description: errorMessage(err) });
      }
    },
    [port, aui, openNative],
  );
}

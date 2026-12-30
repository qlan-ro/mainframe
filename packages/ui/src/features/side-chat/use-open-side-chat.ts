/**
 * useOpenSideChat — the "Open side chat" action's single daemon call + hand-off
 * (todo #344). The side chat opens as a workspace tab (W9).
 *
 * When the parent isn't the active thread, it activates the parent FIRST so the
 * workspace the tab opens in is the one on screen; opening (or revealing) the
 * side chat is idempotent daemon-side (AC 8), so this can run again with no
 * harm. The registry is stamped immediately with the response so the identity
 * guards (tab store, aui fetch) recognize the id before the next `chat.updated`
 * reload closes the gap (UI rule 1).
 */
import { errorMessage } from '@/lib/error-message';
import { useCallback } from 'react';
import { useAui } from '@assistant-ui/react';
import { openSideChat } from '@/lib/api/chats';
import { mfToast } from '@/lib/toast';
import { openLateChat } from '@/features/workspace-chat/late-chat';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useLayoutStore } from '@/store/layout';
import { finishDiscarded } from './discard-side-chat';
import { registerSideChat } from './side-chat-ids';
import { prepareSideChat } from './side-chat-context';
import { claimFirstOpen } from './side-chat-tab-store';
import { openAutomaticSideChatTab, openSideChatTab } from './use-side-chat-tab';
import { takeTurn } from '@/features/sessions/navigation-turn';

/** `activateParent` false opens it in the session on screen, whoever the parent is. */
export type OpenSideChatFn = (
  parentChatId: string,
  activateParent?: boolean,
  selection?: string,
  source?: string,
) => Promise<void>;

export function useOpenSideChat(): OpenSideChatFn {
  const port = useDaemonPort();
  const aui = useAui();

  return useCallback(
    async (parentChatId: string, activateParent = true, selection?: string, source?: string) => {
      const { mainThreadId } = aui.threads.getState();
      const switching = activateParent && mainThreadId !== parentChatId;
      if (switching) takeTurn();
      const switched = switching ? aui.threads.switchToThread(parentChatId) : undefined;
      const sessionId = activateParent ? parentChatId : useLayoutStore.getState().activeSessionId;
      try {
        // A failed switch shows its own error, and the side chat still opens in its parent's workspace.
        const arrived = Promise.resolve(switched).catch(() => undefined);
        const request = prepareSideChat(parentChatId, selection, source).then(async (attach) => {
          await finishDiscarded(parentChatId);
          const opened = await openSideChat(port, parentChatId);
          attach(opened.id);
          await arrived;
          return opened;
        });
        const beside = activateParent ? parentChatId : mainThreadId;
        const { chat: sideChat, takesFocus } = await openLateChat(aui.threads, beside, request);
        registerSideChat(sideChat.id, parentChatId);
        // Opened by hand: never opened for the user again.
        if (sessionId != null) claimFirstOpen(sessionId, sideChat.id, parentChatId);
        if (sessionId == null || takesFocus) openSideChatTab(sideChat.id, sessionId);
        else openAutomaticSideChatTab(sideChat.id, sessionId);
      } catch (err) {
        mfToast.error('Couldn’t open the side chat', { description: errorMessage(err) });
      }
    },
    [port, aui],
  );
}

import { openSideChat } from '@/lib/api/chats';
import { closeChatTab } from '@/features/workspace-chat/conversation-tabs';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useLayoutStore } from '@/store/layout';
import { deleteWithUndo, finishDeletes } from '../undo-delete/delete-with-undo';
import { openSideChatTab } from './use-side-chat-tab';

/** Closes a side chat and deletes it once Undo is over. Undo opens it where it was. */
export function discardSideChat(chatId: string, parentChatId: string, parentTitle?: string): void {
  const sessionId = useLayoutStore.getState().activeSessionId;
  const worker = getActiveDaemon().id;
  deleteWithUndo(
    {
      kind: 'side-chat',
      worker,
      scope: parentChatId,
      key: chatId,
      title: parentTitle ? `Side chat of ${parentTitle}` : 'Side chat',
      verb: 'Discarded',
    },
    () => getActiveDaemon().id === worker && openSideChatTab(chatId, sessionId),
  );
  closeChatTab(chatId);
}

/** A chat has one side chat, so a new one starts only once the discarded one is gone. */
export async function openFreshSideChat(port: number, parentChatId: string) {
  await finishDeletes(({ kind, scope }) => kind === 'side-chat' && scope === parentChatId);
  return openSideChat(port, parentChatId);
}

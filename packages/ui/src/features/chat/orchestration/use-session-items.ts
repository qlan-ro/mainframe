/**
 * The loaded sessions (regular and archived) as `SessionItem`s, for the
 * orchestration surfaces that look other chats up by id: the tasks chip, the
 * `delegate_task` card, and the agent-outbox chip. Re-derived only when the
 * session list itself changes.
 */
import { threadIndex } from '@qlan-ro/mainframe-client-core/sessions/view-model/thread-index';
import { useMemo } from 'react';
import { useAui, useAuiState } from '@assistant-ui/react';
import { usePlacedBot } from '@/features/projects/placed-name';
import { useThreadItems } from '@/features/sessions/runtime/use-thread-items';
import {
  threadItemsToSessionItems,
  type SessionCustom,
  type SessionItem,
} from '@/features/sessions/view-model/chat-to-thread-custom';
import { takeTurn } from '@/features/sessions/navigation-turn';

export function useSessionItems(): SessionItem[] {
  const threadItems = useThreadItems();
  return useMemo(() => threadItemsToSessionItems(threadItems), [threadItems]);
}

/** A thread by daemon id, including items that retain their local slot id. */
export function findByChatId<T extends { id: string; remoteId?: string | undefined }>(
  items: readonly T[],
  chatId: string,
): T | undefined {
  const index = threadIndex(items);
  return index.byId.get(chatId) ?? index.byRemote.get(chatId);
}

export function findSession(items: readonly SessionItem[], chatId: string): SessionItem | undefined {
  return findByChatId(items, chatId);
}

/**
 * A chat's title by its daemon id, or undefined when the chat isn't loaded or
 * has no title yet. A bot's chat carries its project's name. Selects strings
 * alone, so a caller re-renders only when that title changes, not on every session-list update.
 */
export function useChatTitle(chatId: string): string | undefined {
  const title = useAuiState((s) => findByChatId(s.threads.threadItems, chatId)?.title?.trim() || undefined);
  const project = useAuiState(
    (s) => (findByChatId(s.threads.threadItems, chatId)?.custom as SessionCustom | undefined)?.projectId,
  );
  return usePlacedBot(chatId, project) ?? title;
}

export function useOpenSender(chatId: string) {
  const aui = useAui();
  const id = useAuiState((s) => {
    const item = findByChatId(s.threads.threadItems, chatId);
    return item?.status === 'regular' ? item.id : undefined;
  });
  if (!id) return undefined;
  return () => {
    takeTurn();
    aui.threads.switchToThread(id);
  };
}

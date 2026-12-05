/**
 * The loaded sessions (regular and archived) as `SessionItem`s, for the
 * orchestration surfaces that look other chats up by id: the tasks chip, the
 * `delegate_task` card, and the agent-outbox chip. Re-derived only when the
 * session list itself changes.
 */
import { useMemo } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { useThreadItems } from '@/features/sessions/runtime/use-thread-items';
import { threadItemsToSessionItems, type SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';

export function useSessionItems(): SessionItem[] {
  const threadItems = useThreadItems();
  return useMemo(() => threadItemsToSessionItems(threadItems), [threadItems]);
}

/** A thread by daemon id, including items that retain their local slot id. */
export function findByChatId<T extends { id: string; remoteId?: string | undefined }>(
  items: readonly T[],
  chatId: string,
): T | undefined {
  return items.find((it) => it.id === chatId) ?? items.find((it) => it.remoteId === chatId);
}

export function findSession(items: readonly SessionItem[], chatId: string): SessionItem | undefined {
  return findByChatId(items, chatId);
}

/**
 * A chat's title by its daemon id, or undefined when the chat isn't loaded or
 * has no title yet. Selects the string alone, so a caller re-renders only when
 * that title changes, not on every session-list update.
 */
export function useChatTitle(chatId: string): string | undefined {
  return useAuiState((s) => {
    const title = findByChatId(s.threads.threadItems, chatId)?.title?.trim();
    return title || undefined;
  });
}

import { useEffect } from 'react';
import type { z } from 'zod';
import type { embedFindCommand } from '@qlan-ro/mainframe-client-core/embed/bridge';
import { DaemonFind } from '@/features/chat/find/DaemonFind';
import { findPosition, useFindInChatStore } from '@/features/chat/find/find-in-chat-store';
import { useChatExtras } from '@/features/chat/runtime/chat-extras';
import { post } from './native-bridge';

export function applyFindCommand(command: z.output<typeof embedFindCommand>) {
  const find = useFindInChatStore.getState();
  if (command.action === 'close') find.close();
  else if (command.action === 'next') find.next();
  else if (command.action === 'prev') find.prev();
  else if (command.query && command.current) find.replay(command.query, command.current);
  else {
    if (!find.isOpen) find.open();
    if (command.query !== undefined && command.query !== find.query) find.setQuery(command.query);
  }
}

/** The phone draws its own find bar: this searches, steps and highlights for it, and reports back. */
export function EmbedFind({ chatId }: { chatId: string }) {
  const available = useChatExtras()?.canSearchHistory === true;
  const { isOpen, query, loading, truncated, error, serverTotal, matches, activeIndex, close } = useFindInChatStore();
  const { current, total } = findPosition({ serverTotal, matches, activeIndex });
  // Until daemon search first answers, after its debounce, the count is unknown rather than zero.
  const searching = loading || (available && isOpen && query !== '' && serverTotal === null && !error);
  useEffect(() => close, [close]);
  useEffect(() => {
    post({
      type: 'find-state',
      chatId,
      available,
      open: isOpen,
      query,
      current,
      total,
      loading: searching,
      truncated,
      ...(error ? { error } : {}),
    });
  }, [chatId, available, isOpen, query, current, total, searching, truncated, error]);
  return <DaemonFind />;
}

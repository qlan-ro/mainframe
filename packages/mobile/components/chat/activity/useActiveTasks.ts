import { useMemo } from 'react';
import { delegatedTasksOf } from '@qlan-ro/mainframe-client-core/sessions/view-model/agent-provenance';
import { chatToSessionItem } from '@qlan-ro/mainframe-client-core/sessions/view-model/chat-to-thread-custom';
import { activeTasks } from '../../../lib/delegation';
import { useChatsStore } from '../../../store/chats';

/** The tasks a chat delegated: all of them, and those still open. */
export function useActiveTasks(chatId: string) {
  const chats = useChatsStore((s) => s.chats);
  const all = useMemo(() => delegatedTasksOf(chats.map(chatToSessionItem), chatId), [chats, chatId]);
  return { all, open: activeTasks(all) };
}

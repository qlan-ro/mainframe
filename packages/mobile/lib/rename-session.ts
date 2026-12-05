import type { Chat } from '@qlan-ro/mainframe-types';
import { renameChat } from './api';
import { useChatsStore } from '../store/chats';

/**
 * Rename a chat with an optimistic store update; roll back on API failure.
 * The daemon's `chat.updated` event reconciles the final title once it arrives.
 */
export function renameSession(chat: Chat, title: string): void {
  const trimmed = title.trim();
  if (!trimmed || trimmed === chat.title) return;

  const { updateChat } = useChatsStore.getState();
  const previousTitle = chat.title;
  updateChat({ id: chat.id, title: trimmed });

  renameChat(chat.id, trimmed).catch((err: unknown) => {
    console.warn('[sessions] rename failed', err);
    updateChat({ id: chat.id, title: previousTitle });
  });
}

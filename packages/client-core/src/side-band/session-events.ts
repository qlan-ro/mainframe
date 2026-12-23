import type { DaemonEvent } from '@qlan-ro/mainframe-types';
import { chatUpdatedNeedsAttention } from '../sessions/view-model/session-unread';

export function sessionListNeedsReload(event: DaemonEvent): boolean {
  switch (event.type) {
    case 'chat.created':
    case 'chat.updated':
    case 'chat.ended':
    case 'chat.prDetected':
    case 'delegated_task.updated':
    case 'background_task.started':
    case 'background_task.updated':
    case 'background_task.ended':
      return true;
    default:
      return false;
  }
}

/** The chats whose rows an event may have changed; `chat.updated` carries its own chat. */
export function chatsNamedBy(event: DaemonEvent): string[] {
  switch (event.type) {
    case 'chat.created':
      return [event.chat.id];
    case 'delegated_task.updated':
      return [event.task.childChatId, event.task.parentChatId];
    case 'chat.ended':
    case 'chat.prDetected':
    case 'background_task.started':
    case 'background_task.updated':
    case 'background_task.ended':
      return [event.chatId];
    default:
      return [];
  }
}

export function isSideChat(chat: { temporary: boolean; parentChatId?: string | null }): boolean {
  return chat.temporary && chat.parentChatId != null;
}

export function sessionAttentionId(event: DaemonEvent, isKnownSideChat: (id: string) => boolean): string | undefined {
  if (event.type === 'chat.notification' && !isKnownSideChat(event.chatId)) return event.chatId;
  if (event.type === 'chat.updated' && !isSideChat(event.chat) && chatUpdatedNeedsAttention(event)) {
    return event.chat.id;
  }
}

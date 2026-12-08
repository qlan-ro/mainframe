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

export function sessionAttentionId(event: DaemonEvent): string | undefined {
  if (event.type === 'chat.notification') return event.chatId;
  if (event.type === 'chat.updated' && chatUpdatedNeedsAttention(event)) return event.chat.id;
}

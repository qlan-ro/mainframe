import type { DaemonEvent } from '@qlan-ro/mainframe-types';
import type { SessionCustom, SessionItem } from './chat-to-thread-custom';

export function isSessionUnread(item: SessionItem, unread: Set<string>): boolean {
  return unread.has(item.id) || (item.remoteId != null && unread.has(item.remoteId));
}

export function isSessionUnreadById(item: SessionItem, isUnread: (id: string) => boolean): boolean {
  return isUnread(item.id) || (item.remoteId != null && isUnread(item.remoteId));
}

export function setUnread(current: Set<string>, id: string, unread: boolean): Set<string> {
  if (current.has(id) === unread) return current;
  const next = new Set(current);
  if (unread) next.add(id);
  else next.delete(id);
  return next;
}

export function chatUpdatedNeedsAttention(event: Extract<DaemonEvent, { type: 'chat.updated' }>): boolean {
  return event.chat.displayStatus === 'waiting' || event.reason === 'completed' || event.reason === 'error';
}

/** Whether a chat began to wait, or a turn ended, between two reads of it. A send and a result both move the time. */
export function becameUnread(
  was: Pick<SessionCustom, 'displayStatus' | 'isRunning' | 'updatedAt'>,
  now: Pick<SessionCustom, 'displayStatus' | 'isRunning' | 'updatedAt'>,
): boolean {
  if (now.displayStatus === 'waiting') return was.displayStatus !== 'waiting';
  return !now.isRunning && (was.isRunning === true || now.updatedAt > was.updatedAt);
}

import { cancelQueuedMessage, type QueueCancelOutcome } from './api';
import { pendingSendForMessage } from './pending-sends';
import { useChatsStore } from '../store/chats';
import { usePendingSendsStore } from '../store/pending-sends';

// Drop the optimistic copy before the queued echo disappears so it cannot reappear as sent.
export async function cancelQueuedSend(chatId: string, messageId: string): Promise<QueueCancelOutcome> {
  const messages = useChatsStore.getState().messages.get(chatId) ?? [];
  const pending = usePendingSendsStore.getState().byChat.get(chatId) ?? [];
  const send = pendingSendForMessage(messages, pending, messageId);
  if (send) usePendingSendsStore.getState().remove(chatId, [send.id]);
  return cancelQueuedMessage(chatId, messageId);
}

/** What to tell the user when Remove could not take a queued message back. */
export interface RemoveNotice {
  title: string;
  message: string;
}

/**
 * Remove a queued message. Resolves `null` once the daemon took it back, or the notice to show when it could not, in
 * the daemon's words only: it was sent, the daemon cannot tell whether it was, or it is no longer in the queue.
 */
export async function removeQueuedSend(chatId: string, messageId: string): Promise<RemoveNotice | null> {
  switch (await cancelQueuedSend(chatId, messageId)) {
    case 'cancelled':
      return null;
    case 'sent':
      return {
        title: 'This message was already sent',
        message: 'It is part of the conversation now, so it can\u2019t be removed.',
      };
    case 'unknown':
      return {
        title: 'This message may already have been sent',
        message: 'Its delivery could not be confirmed. Check the conversation before you send it again.',
      };
    case 'not_found':
      return {
        title: 'This message is no longer in the queue',
        message: 'It may have been sent, or removed from another device.',
      };
  }
}

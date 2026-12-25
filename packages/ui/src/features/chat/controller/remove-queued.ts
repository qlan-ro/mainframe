import { cancelQueuedMessage, editQueuedMessage, resumeQueuedMessages, sendHeldQueueNow } from '../../../lib/api/chats';
import { mfToast } from '@/lib/toast';
import type { ChatActionHost } from './chat-actions';
import { keyedMessageId } from './keyed-message-id';

/**
 * Remove a queued row. When the daemon could not take it back, say why, in
 * the daemon's words only: it was sent, the daemon cannot tell whether it was,
 * or it is no longer in the queue. Resolves whether the row was removed.
 */
export async function removeQueuedMessage(host: ChatActionHost, messageId: string): Promise<boolean> {
  const outcome = await cancelQueuedMessage(host.getPort(), host.getDaemonId(), messageId);
  switch (outcome) {
    case 'cancelled':
      await settleRemoved(host, messageId);
      return true;
    case 'sent':
      mfToast.info('This message was already sent', {
        description: 'It is part of the conversation now, so it can’t be removed.',
      });
      return false;
    case 'unknown':
      mfToast.warning('This message may already have been sent', {
        description: 'Its delivery could not be confirmed. Check the conversation before you send it again.',
      });
      return false;
    case 'not_found':
      mfToast.info('This message is no longer in the queue', {
        description: 'It may have been sent, or removed from another device.',
      });
      return false;
  }
}

/** A send left unconfirmed by a lost connection was that queued message: removed, it is not offered for Retry. */
async function settleRemoved(host: ChatActionHost, messageId: string): Promise<void> {
  for (const { clientId, status, idempotencyKey } of Object.values(host.getState().pendingUserMessages)) {
    if (status !== 'failed' || !idempotencyKey) continue;
    if ((await keyedMessageId(host.getDaemonId(), idempotencyKey)) !== messageId) continue;
    host.dispatch({ type: 'local.message.reconciled', clientId });
  }
}

export async function resumeQueue(host: ChatActionHost): Promise<void> {
  await resumeQueuedMessages(host.getPort(), host.getDaemonId());
  host.announceUserSend();
}

export async function sendQueueNow(host: ChatActionHost, messageId: string): Promise<void> {
  await sendHeldQueueNow(host.getPort(), host.getDaemonId(), messageId);
  host.announceUserSend();
}

export async function editQueued(host: ChatActionHost, messageId: string, content: string): Promise<void> {
  await editQueuedMessage(host.getPort(), host.getDaemonId(), messageId, content);
}

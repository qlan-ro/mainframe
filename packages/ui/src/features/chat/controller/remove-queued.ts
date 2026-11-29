import { cancelQueuedMessage } from '../../../lib/api/chats';
import { mfToast } from '@/lib/toast';
import type { ChatActionHost } from './chat-actions';

/**
 * Remove a queued row. When the daemon could not take it back, say why: its
 * line already went out, or it may have and the daemon cannot confirm it.
 * Resolves whether the row was removed.
 */
export async function removeQueuedMessage(host: ChatActionHost, messageId: string): Promise<boolean> {
  const removed = await cancelQueuedMessage(host.getPort(), host.getDaemonId(), messageId);
  if (removed) return true;
  const ref = Object.values(host.getState().interactions.queued).find((r) => r.messageId === messageId);
  if (ref?.delivery === 'unconfirmed') {
    mfToast.warning('This message may already have been sent', {
      description:
        'Its delivery could not be confirmed, so it stays in the queue. Check the conversation before you send it again.',
    });
  } else {
    mfToast.info('This message was already sent', {
      description: 'It is part of the conversation now, so it can’t be removed.',
    });
  }
  return false;
}

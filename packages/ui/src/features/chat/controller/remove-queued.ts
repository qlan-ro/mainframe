import {
  cancelQueuedMessage,
  editQueuedMessage,
  resumeQueuedMessages,
  sendHeldQueueNow,
  takeBackQueuedMessage,
  type QueueTakeBack,
} from '../../../lib/api/chats';
import type { QueuedMessageRef } from '@qlan-ro/mainframe-types';
import { mfToast } from '@/lib/toast';
import { add, change, drop, recordsOf } from '../outbox/outbox';
import { isLeftInQueue, type OutboxRecord } from '../outbox/record';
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
      drop((await recordOf(host.getDaemonId(), messageId))?.id);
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

/** The record of a message in the daemon's queue: this window's send, or one already on its way back. */
export async function recordOf(chat: string, messageId: string): Promise<OutboxRecord | undefined> {
  for (const record of recordsOf(chat)) {
    if (record.messageId === messageId || (await keyedMessageId(chat, record.key)) === messageId) return record;
  }
  return undefined;
}

/** Before the daemon is asked to give a queued message back: from here on the outbox carries it, across a quit too. */
export async function askBack(host: ChatActionHost, ref: QueuedMessageRef, stopped?: true): Promise<string> {
  const { messageId, content: text, attachmentIds } = ref;
  const chat = host.getDaemonId();
  const own = await recordOf(chat, messageId);
  if (own) {
    // A Stop's answer goes to the window that waits for it, if one does.
    if (!stopped || isLeftInQueue(own))
      change(own.id, ['sending', 'uncertain'], () => ({ state: 'asking', queued: true, stopped, messageId }));
    return own.id;
  }
  const config = host.getState().chatConfig;
  return add({
    ...{ id: messageId, chat, state: 'asking', at: Date.parse(ref.timestamp), queued: true, stopped, messageId },
    ...(config && { temporary: config.temporary === true, projectId: config.projectId ?? undefined }),
    message: { text, ...(attachmentIds?.length && { attachmentIds }) },
  });
}

export const takeQueuedMessage = (host: ChatActionHost, messageId: string): Promise<QueueTakeBack> =>
  takeBackQueuedMessage(host.getPort(), host.getDaemonId(), messageId);

/**
 * After a Stop: what is still queued has no sender waiting for it here, so the daemon parked it. Marked for the
 * message box to take back too, whichever is next on screen.
 */
export async function holdParked(host: ChatActionHost): Promise<void> {
  for (const ref of Object.values(host.getState().interactions.queued)) {
    if (!ref.steered && !ref.delivery) await askBack(host, ref, true);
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

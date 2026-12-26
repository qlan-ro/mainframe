import {
  cancelQueuedMessage,
  editQueuedMessage,
  resumeQueuedMessages,
  sendHeldQueueNow,
  takeBackQueuedMessage,
  type QueueTakeBack,
} from '../../../lib/api/chats';
import { mfToast } from '@/lib/toast';
import { useHeldQueue } from '../composer/queue/held-queue-store';
import { keepDraft } from '../composer/queue/kept-drafts';
import { acceptUnsent } from './send-outcome';
import { getUnsent } from '../composer/unsent/unsent-store';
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

/** Takes a queued message back for its text. What this window wrote it as is kept first: the removal drops it. */
export async function takeQueuedMessage(host: ChatActionHost, messageId: string): Promise<QueueTakeBack> {
  for (const { idempotencyKey, text, unsentId } of Object.values(host.getState().pendingUserMessages)) {
    if (!idempotencyKey || (await keyedMessageId(host.getDaemonId(), idempotencyKey)) !== messageId) continue;
    keepDraft(messageId, text, getUnsent(unsentId)?.draft);
  }
  const reply = await takeBackQueuedMessage(host.getPort(), host.getDaemonId(), messageId);
  if (reply.outcome === 'cancelled') await settleRemoved(host, messageId, true);
  return reply;
}

/**
 * After a Stop: what is still queued has no sender waiting for it here, so the daemon parked it. Marked for the
 * composer to take back too, whichever is next on screen.
 */
export async function holdParked(host: ChatActionHost): Promise<void> {
  const chatId = host.getDaemonId();
  const waiting = Object.values(host.getState().pendingUserMessages).map(({ idempotencyKey }) =>
    idempotencyKey ? keyedMessageId(chatId, idempotencyKey) : undefined,
  );
  const own = new Set(await Promise.all(waiting));
  const { interactions, chatConfig } = host.getState();
  for (const ref of Object.values(interactions.queued)) {
    if (ref.steered || ref.delivery || own.has(ref.messageId)) continue;
    useHeldQueue.getState().hold(chatId, ref, {
      temporary: chatConfig?.temporary === true,
      projectId: chatConfig?.projectId,
      back: { state: 'asking', stopped: true },
    });
  }
}

/** A send left unconfirmed by a lost connection was that queued message: removed, it is not offered for Retry. */
async function settleRemoved(host: ChatActionHost, messageId: string, returning = false): Promise<void> {
  if (!returning) useHeldQueue.getState().remove(host.getDaemonId(), messageId);
  await reconcileKnown(host, new Set([messageId]));
}

/** The daemon has, or had, these messages: a send of theirs left failed by a lost connection did arrive. */
export async function reconcileKnown(host: ChatActionHost, messageIds: ReadonlySet<string>): Promise<void> {
  for (const { clientId, status, idempotencyKey, unsentId } of Object.values(host.getState().pendingUserMessages)) {
    if (status !== 'failed' || !idempotencyKey) continue;
    if (!messageIds.has(await keyedMessageId(host.getDaemonId(), idempotencyKey))) continue;
    host.dispatch({ type: 'local.message.reconciled', clientId });
    acceptUnsent(host, unsentId);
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

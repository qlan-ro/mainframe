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
import { belongs, type Scope } from '../outbox/scope';
import { add, change, drop, getRecord, OutboxSaveError, scope, useOutbox } from '../outbox/outbox';
import { isLeftInQueue, type OutboxRecord } from '../outbox/record';
import type { ChatActionHost } from './chat-actions';
import { keyedMessageId } from './keyed-message-id';

/**
 * Remove a queued row. When the daemon could not take it back, say why, in
 * the daemon's words only: it was sent, the daemon cannot tell whether it was,
 * or it is no longer in the queue. Resolves whether the row was removed.
 */
export async function removeQueuedMessage(host: ChatActionHost, messageId: string): Promise<boolean> {
  const place = scope(host.getDaemonId(), host.getPort());
  const outcome = await cancelQueuedMessage(place.port, place.chat, messageId);
  switch (outcome) {
    case 'cancelled':
      drop((await recordOf(place, messageId))?.id, ['sending', 'uncertain']);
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

// A stale queue row may still be clicked after the prompt and its record are gone.
const removed = new WeakMap<ChatActionHost, Promise<Set<string>>>();

export function rememberRemoval(host: ChatActionHost, record: OutboxRecord) {
  const ids = removed.get(host) ?? new Set<string>();
  const messageId = record.messageId ?? keyedMessageId(record.chat, record.key);
  removed.set(
    host,
    Promise.all([ids, messageId]).then(([known, id]) => known.add(id)),
  );
}

/** The record of a message in the daemon's queue: this window's send, or one already on its way back. */
async function recordOf(place: Scope, messageId: string) {
  const matches = (r: OutboxRecord) => belongs(r, place) && r.chat === place.chat;
  for (const record of useOutbox.getState().records.filter(matches)) {
    if (record.messageId === messageId || (await keyedMessageId(place.chat, record.key)) === messageId) {
      const now = getRecord(record.id);
      if (now && matches(now) && now.key === record.key) return now;
    }
  }
}

export async function askBack(
  host: ChatActionHost,
  ref: QueuedMessageRef,
  stopped?: true,
  place = scope(host.getDaemonId(), host.getPort()),
): Promise<string> {
  const { messageId, content: text, attachmentIds } = ref;
  const config = host.getState().chatConfig;
  const found = await recordOf(place, messageId);
  const gone = !found && (await removed.get(host))?.has(messageId);
  const own =
    found ??
    useOutbox.getState().records.find((r) => belongs(r, place) && r.chat === place.chat && r.messageId === messageId);
  const fields = {
    state: 'asking',
    queued: true,
    stopped,
    messageId,
    inQueue: undefined,
    resuming: undefined,
  } as const;
  if (own) {
    if (own.token || own.state === 'asking' || (stopped && !isLeftInQueue(own))) return '';
    const asking = change(own.id, ['sending', 'uncertain'], () => fields, undefined, true);
    if (!asking && ['sending', 'uncertain'].includes(own.state)) throw new OutboxSaveError();
    return asking?.id ?? '';
  }
  if (gone) return '';
  return add(
    place,
    {
      ...fields,
      at: Date.parse(ref.timestamp),
      ...(config && { temporary: config.temporary === true, projectId: config.projectId ?? undefined }),
      message: { text, ...(attachmentIds?.length && { attachmentIds }) },
    },
    true,
  );
}

export const takeQueuedMessage = (host: ChatActionHost, messageId: string): Promise<QueueTakeBack> =>
  takeBackQueuedMessage(host.getPort(), host.getDaemonId(), messageId);

/**
 * After a Stop: what is still queued has no sender waiting for it here, so the daemon parked it. Marked for the
 * message box to take back too, whichever is next on screen.
 */
export async function holdParked(
  host: ChatActionHost,
  place = scope(host.getDaemonId(), host.getPort()),
): Promise<void> {
  for (const ref of Object.values(host.getState().interactions.queued)) {
    if (!ref.steered && !ref.delivery) await askBack(host, ref, true, place);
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

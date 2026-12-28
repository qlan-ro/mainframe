import type { QueueCancelReason, QueuedMessageRef, QueuedMessageStatus } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';

export type QueueCancelOutcome = 'cancelled' | QueueCancelReason;

/** `message` is what the queue last held. A daemon from before it was returned sends none. */
export type QueueTakeBack = { outcome: 'cancelled'; message?: QueuedMessageRef } | { outcome: QueueCancelReason };

interface CancelReply {
  cancelled?: boolean;
  reason?: QueueCancelReason;
  message?: QueuedMessageRef;
}

type Http = Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request' | 'requestEmpty'>;

export function createChatQueueApi(http: Http) {
  return { ...queueControls(http), ...queueEditing(http) };
}

function queueControls(http: Http) {
  const resumeQueuedMessages = (port: number, chatId: string): Promise<void> =>
    http.requestEmpty('POST', `${http.apiBase(port)}/api/chats/${chatId}/queue/resume`);

  /**
   * Send the clicked row of a queue held by the provider's work, even though that work may still be running.
   * The daemon refuses (HTTP 409) when the row is no longer the head the hold is about.
   */
  const sendHeldQueueNow = (port: number, chatId: string, messageId: string): Promise<void> =>
    http.requestEmpty('POST', `${http.apiBase(port)}/api/chats/${chatId}/queue/send-now`, { messageId });

  const confirmQueuedMessage = (port: number, chatId: string, messageId: string): Promise<void> =>
    http.requestEmpty(
      'POST',
      `${http.apiBase(port)}/api/chats/${chatId}/queue/${encodeURIComponent(messageId)}/confirm`,
    );

  return { resumeQueuedMessages, sendHeldQueueNow, confirmQueuedMessage };
}

function queueEditing(http: Http) {
  const editQueuedMessage = (port: number, chatId: string, messageId: string, content: string): Promise<void> =>
    http.requestEmpty('PATCH', `${http.apiBase(port)}/api/chats/${chatId}/queue/${messageId}`, { content });

  async function takeBackQueuedMessage(port: number, chatId: string, messageId: string): Promise<QueueTakeBack> {
    const data = await http.request<CancelReply | undefined>(
      'DELETE',
      `${http.apiBase(port)}/api/chats/${chatId}/queue/${encodeURIComponent(messageId)}`,
    );
    if (data?.cancelled !== true) return { outcome: data?.reason ?? 'unknown' };
    return { outcome: 'cancelled', ...(data?.message && { message: data.message }) };
  }

  const cancelQueuedMessage = async (port: number, chatId: string, messageId: string): Promise<QueueCancelOutcome> =>
    (await takeBackQueuedMessage(port, chatId, messageId)).outcome;

  /** Where a message stands: still queued, in the conversation, or in neither. Rejects when the daemon can't tell. */
  const queuedMessageStatus = (port: number, chatId: string, messageId: string): Promise<QueuedMessageStatus> =>
    http.request<QueuedMessageStatus>(
      'GET',
      `${http.apiBase(port)}/api/chats/${chatId}/queue/${encodeURIComponent(messageId)}`,
    );

  return { editQueuedMessage, cancelQueuedMessage, takeBackQueuedMessage, queuedMessageStatus };
}

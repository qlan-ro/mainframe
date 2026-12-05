import type { QueueCancelReason, QueueCancelResponse } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';

export type InterruptOutcome = 'stopped' | 'forceStopped' | 'nothingToStop';
export type QueueCancelOutcome = 'cancelled' | QueueCancelReason;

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

  const interruptChat = (port: number, chatId: string): Promise<void> =>
    http.requestEmpty('POST', `${http.apiBase(port)}/api/chats/${chatId}/interrupt`);

  const interruptCodex = (port: number, chatId: string): Promise<{ outcome: InterruptOutcome }> =>
    http.request('POST', `${http.apiBase(port)}/api/chats/${chatId}/interrupt`);

  return { resumeQueuedMessages, sendHeldQueueNow, confirmQueuedMessage, interruptChat, interruptCodex };
}

function queueEditing(http: Http) {
  const editQueuedMessage = (port: number, chatId: string, messageId: string, content: string): Promise<void> =>
    http.requestEmpty('PATCH', `${http.apiBase(port)}/api/chats/${chatId}/queue/${messageId}`, { content });

  /**
   * Take a queued message back before the CLI consumes it, or learn why it could
   * not be. A daemon from before that answer existed sends no data; it is read as
   * taken back, because losing the text is worse than offering it again (and a
   * message that reached the conversation is never offered). A refusal without a
   * reason (an older daemon) is `unknown`: only the daemon can say it was sent.
   */
  async function cancelQueuedMessage(port: number, chatId: string, messageId: string): Promise<QueueCancelOutcome> {
    const data = await http.request<Partial<QueueCancelResponse> | undefined>(
      'DELETE',
      `${http.apiBase(port)}/api/chats/${chatId}/queue/${messageId}`,
    );
    if (data?.cancelled !== false) return 'cancelled';
    return data.reason ?? 'unknown';
  }

  return { editQueuedMessage, cancelQueuedMessage };
}

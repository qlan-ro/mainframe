/**
 * Why `DELETE /api/chats/{id}/queue/{messageId}` could not take a queued message back. Only `sent` means it
 * reached the provider; `unknown` means the daemon cannot tell; `not_found` means no queued message has that id.
 */
export type QueueCancelReason = 'sent' | 'unknown' | 'not_found';

/**
 * The body of `DELETE /api/chats/{id}/queue/{messageId}`. `message` is the message as the queue last held it, edits
 * from any device included. Its attachments stay downloadable until the chat is deleted.
 */
export type QueueCancelResponse =
  { cancelled: true; message: QueuedMessageRef } | { cancelled: false; reason: QueueCancelReason };

/**
 * The body of `GET /api/chats/{id}/queue/{messageId}`: where one message stands, also after a restart.
 * A `queued` message with a `delivery` may have reached the agent already. `delivered`: it is in the conversation.
 * `unknown`: it is on its way out. `not_found`: it is in neither, so nothing will send it.
 */
export type QueuedMessageStatus =
  { state: 'queued'; message: QueuedMessageRef } | { state: 'delivered' | 'unknown' | 'not_found' };

/** Tracks a message that was sent to stdin while the CLI was busy. */
export interface QueuedMessageRef {
  /** Why the daemon still holds it. On a steered one: what it waits for. */
  pauseReason?: string;
  /** The pause is the provider's work outlasting the queue's wait: the row offers Send now, not Resume. */
  heldByWork?: boolean;
  delivery?: string;
  /** The display message ID (from MessageCache) */
  messageId: string;
  chatId: string;
  /** UUID sent to the CLI for cancel/tracking */
  uuid: string;
  content: string;
  attachmentIds?: string[];
  timestamp: string;
  /** Folded into the running turn instead of waiting for it to end. */
  steered?: boolean;
}

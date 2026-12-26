/**
 * Why `DELETE /api/chats/{id}/queue/{messageId}` could not take a queued message back. Only `sent` means it
 * reached the provider; `unknown` means the daemon cannot tell; `not_found` means no queued message has that id.
 */
export type QueueCancelReason = 'sent' | 'unknown' | 'not_found';

/** The body of `DELETE /api/chats/{id}/queue/{messageId}`. */
export interface QueueCancelResponse {
  cancelled: boolean;
  /** Set when `cancelled` is false. A daemon from before this field sends none. */
  reason?: QueueCancelReason;
}

/** Tracks a message that was sent to stdin while the CLI was busy. */
export interface QueuedMessageRef {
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

export interface InsertedSendsHost {
  /** Whether the shown transcript holds the user message with this wire id. */
  shows(messageId: string): boolean;
  reconciled(clientId: string): void;
}

/**
 * Optimistic sends the daemon answered as inserted. Each leaves once the transcript holds its message,
 * matched by the answer's `messageId` only: the answer and the `user_message` update arrive in either order.
 */
export class InsertedSends {
  private readonly waiting = new Map<string, string>();

  constructor(private readonly host: InsertedSendsHost) {}

  inserted(messageId: string, clientId: string): void {
    this.waiting.set(messageId, clientId);
    this.settle();
  }

  /** Call after the transcript changes. */
  settle(): void {
    for (const [messageId, clientId] of this.waiting) {
      if (!this.host.shows(messageId)) continue;
      this.waiting.delete(messageId);
      this.host.reconciled(clientId);
    }
  }
}

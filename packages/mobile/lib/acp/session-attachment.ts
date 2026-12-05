import type { ChatSessionClient } from './session-types';

export interface AttachmentSnapshot {
  owner: object;
  connectionGeneration: number;
  binding: number;
}

export class SessionAttachment {
  client: ChatSessionClient | null = null;
  subscribed = false;
  binding = 0;
  private owner: object = {};
  private connectionGeneration = 0;
  private readonly pending = new Set<object>();
  private readonly subscriptions: Array<() => void> = [];

  get currentConnection(): boolean {
    return this.client?.connectionGeneration === this.connectionGeneration;
  }

  get pendingCount(): number {
    return this.pending.size;
  }

  bind(client: ChatSessionClient): void {
    this.client = client;
    this.subscribed = true;
    this.binding += 1;
    this.connectionGeneration = client.connectionGeneration;
    this.owner = {};
  }

  listen(...subscriptions: Array<() => void>): void {
    this.subscriptions.push(...subscriptions);
  }

  capture(): AttachmentSnapshot {
    return {
      owner: this.owner,
      connectionGeneration: this.requireClient().connectionGeneration,
      binding: this.binding,
    };
  }

  current(snapshot: AttachmentSnapshot): boolean {
    return (
      this.subscribed &&
      this.owner === snapshot.owner &&
      this.binding === snapshot.binding &&
      this.client?.connectionGeneration === snapshot.connectionGeneration
    );
  }

  begin(): object {
    const token = {};
    this.pending.add(token);
    return token;
  }
  end(token: object): void {
    this.pending.delete(token);
  }

  invalidate(): void {
    const owner = this.owner;
    this.owner = {};
    this.pending.clear();
    this.client?.cancelResumeOwner(owner);
  }

  refreshConnection(): boolean {
    const generation = this.requireClient().connectionGeneration;
    if (this.connectionGeneration === generation) return false;
    this.connectionGeneration = generation;
    this.invalidate();
    return true;
  }

  detach(chatId: string): void {
    if (!this.subscribed) return;
    this.subscribed = false;
    this.invalidate();
    this.subscriptions.splice(0).forEach((unsubscribe) => unsubscribe());
    this.client?.detach(chatId);
  }

  requireClient(): ChatSessionClient {
    if (!this.client) throw new Error('[acp] chat session not attached');
    return this.client;
  }
}

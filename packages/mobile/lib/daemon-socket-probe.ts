import type { DaemonWsClient } from '@qlan-ro/mainframe-client-core/side-band/ws-client';
import type { DaemonEvent } from '@qlan-ro/mainframe-types';

const PROBE_PREFIX = '__mobile_socket_probe__:';
const PROBE_TIMEOUT_MS = 5000;

export class DaemonSocketProbe {
  private sequence = 0;
  private pending: { id: string; timer: ReturnType<typeof setTimeout> } | null = null;

  start(client: DaemonWsClient, onTimeout: () => void): void {
    if (this.pending) return;
    const chatId = PROBE_PREFIX + ++this.sequence;
    const timer = setTimeout(() => {
      this.pending = null;
      onTimeout();
    }, PROBE_TIMEOUT_MS);
    this.pending = { id: chatId, timer };
    try {
      client.subscribe(chatId, true);
    } catch {
      this.cancel();
      onTimeout();
    }
  }

  consume(client: DaemonWsClient, event: DaemonEvent): boolean {
    if (event.type !== 'subscribe:ack' && event.type !== 'worktree.offer.snapshot') return false;
    if (!event.chatId.startsWith(PROBE_PREFIX)) return false;
    if (event.type === 'subscribe:ack') {
      if (this.pending?.id === event.chatId) this.cancel();
      // Older daemons may ignore offerSnapshotOnly.
      client.unsubscribe(event.chatId);
    }
    return true;
  }

  cancel(): void {
    if (this.pending) clearTimeout(this.pending.timer);
    this.pending = null;
  }
}

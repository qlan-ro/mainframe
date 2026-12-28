import type { DaemonWsClient } from '@qlan-ro/mainframe-client-core/side-band/ws-client';
import type { DaemonEvent } from '@qlan-ro/mainframe-types';

const PROBE_PREFIX = '__mobile_socket_probe__:';
const PROBE_TIMEOUT_MS = 5000;

export class DaemonSocketProbe {
  private sequence = 0;
  private pending: { id: string; timer: ReturnType<typeof setTimeout> } | null = null;

  private readonly waits = new Map<string, { done: () => void; fail: () => void }>();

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

  /** Resolves once every event sent before now was handled: the answer comes over the same socket, behind them. */
  caughtUp(client: DaemonWsClient): Promise<void> {
    return new Promise((resolve, reject) => {
      const chatId = PROBE_PREFIX + ++this.sequence;
      const end = (settle: () => void) => {
        clearTimeout(timer);
        this.waits.delete(chatId);
        settle();
      };
      const fail = () => end(() => reject(new Error('The worker didn’t answer.')));
      const timer = setTimeout(fail, PROBE_TIMEOUT_MS);
      this.waits.set(chatId, { done: () => end(resolve), fail });
      client.subscribe(chatId, true);
    });
  }

  /** The socket closed: what waits for it to catch up never will. */
  lost(): void {
    this.cancel();
    for (const { fail } of [...this.waits.values()]) fail();
  }

  consume(client: DaemonWsClient, event: DaemonEvent): boolean {
    if (event.type !== 'subscribe:ack' && event.type !== 'worktree.offer.snapshot') return false;
    if (!event.chatId.startsWith(PROBE_PREFIX)) return false;
    if (event.type === 'subscribe:ack') {
      if (this.pending?.id === event.chatId) this.cancel();
      this.waits.get(event.chatId)?.done();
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

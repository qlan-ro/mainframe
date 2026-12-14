import { getChat } from '../../../lib/api/chats';
import { useHeldQueue } from '../composer/queue/held-queue-store';
import type { ChatActionHost } from './chat-actions';

/**
 * Stop, for every provider: one `session/cancel`. It ends the turn and withdraws every prompt not yet
 * inserted, from any device; each comes back to its sender. A press while a Stop is on its way, or while
 * the turn winds down, sends nothing more.
 */
export class ChatStop {
  private request: Promise<void> | null = null;
  constructor(
    private readonly host: ChatActionHost,
    private readonly cancelSession: () => Promise<void>,
    private readonly sendRevision: () => number,
  ) {}

  cancel(): Promise<void> {
    if (this.request) return this.request;
    if (this.host.getState().runState.type === 'cancelling') return Promise.resolve();
    this.request = this.stop().finally(() => {
      this.request = null;
    });
    return this.request;
  }

  private async stop(): Promise<void> {
    const chatId = this.host.getDaemonId();
    useHeldQueue.getState().releaseUnsent(chatId);
    const version = this.sendRevision();
    await this.cancelSession();
    if (this.host.getState().runState.type !== 'running') return;
    this.host.dispatch({ type: 'run.cancelling' });
    await this.confirmIdle(chatId, version);
  }

  /** A turn that had ended already sends no `state_update`: a run only this client saw settles here. */
  private async confirmIdle(chatId: string, version: number): Promise<void> {
    const { run } = this.host.getState();
    const chat = await getChat(this.host.getPort(), chatId).catch(() => null);
    if (chat?.isRunning === false && chat.displayStatus !== 'waiting' && run === this.host.getState().run) {
      this.settle(chatId, version);
    }
  }

  private settle(chatId: string, version: number): void {
    const run = this.host.getState().runState;
    if (
      this.host.getDaemonId() === chatId &&
      version === this.sendRevision() &&
      (run.type === 'running' || run.type === 'cancelling')
    ) {
      this.host.dispatch({ type: 'run.stopped' });
    }
  }
}

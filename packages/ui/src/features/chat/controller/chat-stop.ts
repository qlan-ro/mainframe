import { getChat, interruptChat, interruptCodex } from '../../../lib/api/chats';
import { mfToast } from '../../../lib/toast';
import { useHeldQueue } from '../composer/queue/held-queue-store';
import { holdQueuedMessages, type ChatActionHost } from './chat-actions';
import type { ChatStateEvent } from './chat-thread-state';

export class ChatStop {
  private request: Promise<void> | null = null;
  private runVersion = 0;

  constructor(
    private readonly host: ChatActionHost,
    private readonly notifyCancel: () => void,
  ) {}

  observe(event: ChatStateEvent): void {
    if (event.type !== 'run.started') return;
    const run = this.host.getState().runState;
    if (
      event.optimistic ||
      run.type !== 'running' ||
      (event.startedAtMs !== undefined && event.startedAtMs !== run.startedAtMs) ||
      (!event.replayed && event.startedAtMs === undefined)
    ) {
      this.runVersion += 1;
    }
  }

  async cancel(): Promise<void> {
    const chatId = this.host.getDaemonId();
    const port = this.host.getPort();
    useHeldQueue.getState().releaseUnsent(chatId);
    const { chatConfig, runState } = this.host.getState();
    const adapter = chatConfig?.adapterId;
    const version = this.runVersion;
    if (adapter === 'codex') {
      this.request ??= interruptCodex(port, chatId)
        .then(({ outcome }) => {
          if (outcome === 'nothingToStop') this.settle(chatId, version);
          if (outcome === 'forceStopped') mfToast.info('Stopped the unresponsive provider process');
        })
        .finally(() => {
          this.request = null;
        });
      return this.request;
    }
    if (runState.type !== 'running') {
      if (adapter === 'claude') await interruptChat(port, chatId);
      return;
    }
    this.host.dispatch({ type: 'run.cancelling' });
    if (adapter !== 'claude') await holdQueuedMessages(this.host);
    try {
      this.notifyCancel();
    } catch (error) {
      this.host.dispatch({ type: 'run.failed', error });
      throw error;
    }
    if (adapter === 'claude') {
      const chat = await getChat(port, chatId).catch(() => null);
      if (
        chat?.isRunning === false &&
        chat.displayStatus !== 'waiting' &&
        this.host.getState().runState.type === 'cancelling'
      ) {
        this.settle(chatId, version);
      }
    }
  }

  private settle(chatId: string, version: number): void {
    const run = this.host.getState().runState;
    if (
      this.host.getDaemonId() === chatId &&
      version === this.runVersion &&
      (run.type === 'running' || run.type === 'cancelling')
    ) {
      this.host.dispatch({ type: 'run.stopped' });
    }
  }
}

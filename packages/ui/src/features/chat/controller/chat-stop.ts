import { getChat, interruptChat, interruptCodex } from '../../../lib/api/chats';
import { mfToast } from '../../../lib/toast';
import { useHeldQueue } from '../composer/queue/held-queue-store';
import { holdQueuedMessages, type ChatActionHost } from './chat-actions';

export class ChatStop {
  private request: Promise<void> | null = null;
  constructor(
    private readonly host: ChatActionHost,
    private readonly notifyCancel: () => void,
    private readonly sendRevision: () => number,
  ) {}

  async cancel(): Promise<void> {
    const chatId = this.host.getDaemonId();
    const port = this.host.getPort();
    useHeldQueue.getState().releaseUnsent(chatId);
    const { chatConfig, runState, run } = this.host.getState();
    const adapter = chatConfig?.adapterId;
    const version = this.sendRevision();
    if (adapter === 'codex') {
      this.request ??= interruptCodex(port, chatId)
        .then(async ({ outcome }) => {
          if (outcome === 'nothingToStop') {
            if (version !== this.sendRevision()) return;
            const { runState: current, run: currentRun } = this.host.getState();
            if (
              current.type === 'running' &&
              (runState.type !== 'running' || currentRun !== run || runState.startedAtMs !== current.startedAtMs)
            ) {
              await this.confirmIdle(port, chatId, version);
            } else {
              this.settle(chatId, version);
            }
          }
          if (outcome === 'forceStopped') mfToast.info('Stopped the unresponsive provider process');
        })
        .finally(() => {
          this.request = null;
        });
      return this.request;
    }
    if (runState.type !== 'running') {
      if (adapter === 'claude') {
        await interruptChat(port, chatId);
        await this.confirmIdle(port, chatId, version);
      }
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
    if (adapter === 'claude') await this.confirmIdle(port, chatId, version);
  }

  private async confirmIdle(port: number, chatId: string, version: number): Promise<void> {
    const { run } = this.host.getState();
    const chat = await getChat(port, chatId).catch(() => null);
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

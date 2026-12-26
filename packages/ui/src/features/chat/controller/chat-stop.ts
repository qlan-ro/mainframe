import type { Chat } from '@qlan-ro/mainframe-types';
import { getChat } from '../../../lib/api/chats';
import type { ChatActionHost } from './chat-actions';
import type { SendAttempt } from './send-attempt';

/**
 * Stop, for every provider: one `session/cancel`. It ends the turn and withdraws every prompt not yet
 * inserted, from any device; each comes back to its sender. A press while a Stop is on its way, or while
 * the turn winds down, sends nothing more. A send of this window not written yet goes back too.
 */
export class ChatStop {
  private request: Promise<void> | null = null;
  private stops = 0;
  constructor(
    private readonly host: ChatActionHost,
    private readonly cancelSession: () => Promise<void>,
    private readonly sendRevision: () => number,
  ) {}

  /** Call once the send has started its run. */
  beginSend(): SendAttempt {
    const at = this.stops;
    return { live: () => at === this.stops, revision: this.sendRevision() };
  }

  /** What has not been written yet stays here, with only sub-agents running too. */
  withhold(): void {
    this.stops += 1;
  }

  cancel(): Promise<void> {
    if (this.request) return this.request;
    if (this.host.getState().runState.type === 'cancelling') return Promise.resolve();
    this.withhold();
    this.request = this.stop().finally(() => {
      this.request = null;
    });
    return this.request;
  }

  /**
   * The daemon answered the send. A retry of a message already in, or one refused or withdrawn, starts no
   * turn, so no state follows: its run settles when it is the newest and the daemon runs nothing. That run may
   * be the confirmed one of the first attempt, whose idle a dropped socket or a catch-up still held can miss.
   */
  async settleAnswered({ revision }: SendAttempt, uncertain = false): Promise<void> {
    const { run, runState } = this.host.getState();
    if (!run || (run.confirmed && !uncertain) || runState.type !== 'running' || revision !== this.sendRevision())
      return;
    await this.confirmIdle(this.host.getDaemonId(), revision);
  }

  private async stop(): Promise<void> {
    const chatId = this.host.getDaemonId();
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
    if (chat && foregroundIdle(chat) && run === this.host.getState().run) this.settle(chatId, version);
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

/** `displayStatus` waits on any gate, a background task's too: the foreground process says whether the turn runs. */
function foregroundIdle(chat: Chat): boolean {
  if (chat.processState !== undefined) return chat.processState !== 'working';
  return chat.isRunning === false && chat.displayStatus !== 'waiting';
}

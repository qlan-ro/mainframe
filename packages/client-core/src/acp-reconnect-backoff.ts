import type { AcpClock } from './acp-runtime';
import { NotSentError } from './not-sent-error';

const BASE_DELAY_MS = 1_000;
const MAX_DELAY_MS = 15_000;
/** The longest a prompt or a Stop waits for the connection. */
export const CONNECT_WAIT_MS = 15_000;

/** One pending reconnect at a time, each wait twice the last up to a ceiling, until a handshake succeeds. */
export class ReconnectBackoff {
  private cancelTimer: (() => void) | null = null;
  private delayMs = BASE_DELAY_MS;

  constructor(private readonly clock: AcpClock) {}

  reset(): void {
    this.delayMs = BASE_DELAY_MS;
  }

  cancel(): void {
    this.cancelTimer?.();
    this.cancelTimer = null;
  }

  schedule(attempt: () => void): void {
    if (this.cancelTimer !== null) return;
    const delay = this.delayMs;
    this.delayMs = Math.min(this.delayMs * 2, MAX_DELAY_MS);
    this.cancelTimer = this.clock.schedule(() => {
      this.cancelTimer = null;
      attempt();
    }, delay);
  }
}

/**
 * The connection attempt, with a limit: however it fails, whatever waited for it was not written.
 * `giveUp` must end the attempt, so the next caller does not wait for the same dead socket.
 */
export function connectedInTime(clock: AcpClock, attempt: Promise<void>, giveUp: () => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const fail = (message: string) => reject(new NotSentError(message));
    const cancel = clock.schedule(giveUp, CONNECT_WAIT_MS);
    attempt
      .then(resolve, (error: unknown) => fail(error instanceof Error ? error.message : String(error)))
      .finally(cancel);
  });
}

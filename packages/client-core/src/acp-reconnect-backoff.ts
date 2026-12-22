import type { AcpClock } from './acp-runtime';

const BASE_DELAY_MS = 1_000;
const MAX_DELAY_MS = 15_000;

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

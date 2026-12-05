const BASE_DELAY_MS = 1_000;
const MAX_DELAY_MS = 30_000;

export class FullReplayRetry {
  private inFlight = false;
  private generation = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private delayMs = 0;
  private gaveUp = false;
  private wipePending = false;

  constructor(
    private readonly replay: () => Promise<void>,
    private readonly chatId: () => string,
    private readonly settled: (success: boolean) => void = () => {},
  ) {}

  get busy(): boolean {
    return this.inFlight || this.timer !== null || this.gaveUp;
  }
  requestResync(): void {
    if (this.busy) return;
    void this.run();
  }

  /** Never dropped: supersedes an armed retry, waits out an in-flight replay, restarts the backoff. */
  requestWipe(): void {
    this.reset();
    if (this.inFlight) {
      this.wipePending = true;
      return;
    }
    this.clearTimer();
    void this.run();
  }

  /** A successful resume from any path clears the failure streak, including a give-up. */
  reset(): void {
    this.delayMs = 0;
    this.gaveUp = false;
  }

  cancel(): void {
    this.generation += 1;
    this.inFlight = false;
    this.wipePending = false;
    this.clearTimer();
  }

  private clearTimer(): void {
    if (this.timer === null) return;
    clearTimeout(this.timer);
    this.timer = null;
  }

  private async run(): Promise<void> {
    const generation = this.generation;
    this.inFlight = true;
    let success = false;
    try {
      await this.replay();
      if (generation !== this.generation) return;
      success = true;
      this.reset();
    } catch (error) {
      if (generation !== this.generation) return;
      console.warn('[acp] full re-replay failed', error);
      this.scheduleRetry();
    } finally {
      if (generation === this.generation) {
        this.inFlight = false;
        this.runPendingWipe();
        this.settled(success);
      }
    }
  }

  private runPendingWipe(): void {
    if (!this.wipePending) return;
    this.wipePending = false;
    this.clearTimer();
    this.reset();
    void this.run();
  }

  private scheduleRetry(): void {
    if (this.delayMs >= MAX_DELAY_MS) {
      this.gaveUp = true;
      console.warn(`[acp] giving up the full re-replay for ${this.chatId()} — a gap or reattach will retry`);
      return;
    }
    this.delayMs = this.delayMs === 0 ? BASE_DELAY_MS : Math.min(this.delayMs * 2, MAX_DELAY_MS);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.run();
    }, this.delayMs);
  }
}

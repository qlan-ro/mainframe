/**
 * Client half of the heartbeat sync contract: a `sequence` jump greater than
 * one (a dropped frame) or silence past two intervals (a stalled socket the
 * OS has not reported closed yet) both ask the owner to `session/resume`.
 */
const SILENCE_MULTIPLIER = 2;
const WAKE_GRACE_MS = 5_000;

export class HeartbeatWatchdog {
  private paused = false;
  private lastHeartbeatAt = 0;
  private lastSequence: number | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly intervalMs: number,
    private readonly onGap: () => void,
  ) {}

  /** Call once per received `_mainframe.dev/heartbeat`. */
  observe(sequence: number): void {
    this.lastHeartbeatAt = Date.now();
    if (this.lastSequence !== null && sequence - this.lastSequence > 1) this.onGap();
    this.lastSequence = sequence;
    this.rearm();
  }

  get stale(): boolean {
    return Date.now() - this.lastHeartbeatAt >= this.intervalMs * SILENCE_MULTIPLIER;
  }

  arm(): void {
    this.lastHeartbeatAt = Date.now();
    this.rearm();
  }

  pause(): void {
    this.paused = true;
    this.stop();
  }

  wake(onTimeout: () => void): void {
    this.paused = false;
    if (this.stale) {
      this.stop();
      this.timer = setTimeout(onTimeout, WAKE_GRACE_MS);
    } else {
      this.rearm(this.intervalMs * SILENCE_MULTIPLIER - (Date.now() - this.lastHeartbeatAt));
    }
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private rearm(delay = this.intervalMs * SILENCE_MULTIPLIER): void {
    this.stop();
    if (this.paused) return;
    this.timer = setTimeout(() => {
      this.onGap();
      // A wedged-but-open socket must keep retrying rather than going quiet after one gap.
      this.rearm();
    }, delay);
  }
}

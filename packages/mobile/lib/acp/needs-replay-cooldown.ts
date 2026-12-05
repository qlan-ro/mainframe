const BASE_DELAY = 2_000;
const MAX_DELAY = 30_000;

export class NeedsReplayCooldown {
  private dirty = false;
  private recovering = false;
  private delay = BASE_DELAY;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly request: () => void,
    private readonly busy: () => boolean,
  ) {}

  signal(): void {
    this.dirty = true;
    this.flush();
  }

  flush(): void {
    if (!this.dirty || this.recovering || this.timer !== null || this.busy()) return;
    this.dirty = false;
    this.recovering = true;
    this.request();
  }

  settled(success: boolean): void {
    if (!success) return;
    if (!this.recovering) {
      this.flush();
      return;
    }
    this.recovering = false;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.delay = this.dirty ? Math.min(this.delay * 2, MAX_DELAY) : BASE_DELAY;
      this.flush();
    }, this.delay);
  }

  cancel(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.dirty = false;
    this.recovering = false;
    this.delay = BASE_DELAY;
  }
}

/**
 * Recovery from a snapshot message the client could not read (todo #467).
 * The replay it belonged to is aborted, so its stage never publishes and its
 * cursor is never committed. A retry resumes from the settled cursor after a
 * short backoff, at most `SNAPSHOT_RETRY_LIMIT` times in a row: a daemon that
 * keeps sending the same bad chunk would otherwise be asked again forever.
 * Past the limit the chat keeps its transcript and cursor and logs once.
 */
export const SNAPSHOT_RETRY_LIMIT = 2;
export const SNAPSHOT_RETRY_BACKOFF_MS = 250;

export interface SnapshotRejectionDeps {
  getChatId: () => string;
  /** Aborts the open replay; `false` when none was open (an already-aborted replay's later chunk). */
  abortOpenReplay: () => boolean;
  /** Resumes from the settled cursor. */
  resume: () => void;
}

export class SnapshotRejectionRecovery {
  private retries = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private gaveUp = false;

  constructor(private readonly deps: SnapshotRejectionDeps) {}

  /** One rejected message. Further rejections within the replay it aborted count as the same one. */
  reject(): void {
    if (!this.deps.abortOpenReplay() || this.timer !== null) return;
    if (this.retries >= SNAPSHOT_RETRY_LIMIT) {
      if (!this.gaveUp) console.warn(`[acp-session] gave up replaying ${this.deps.getChatId()} after unreadable rows`);
      this.gaveUp = true;
      return;
    }
    this.retries += 1;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.deps.resume();
    }, SNAPSHOT_RETRY_BACKOFF_MS * this.retries);
  }

  /** A replay published whole: the next bad chunk gets the full retry budget again. */
  replayPublished(): void {
    this.retries = 0;
    this.gaveUp = false;
  }

  /** A detach, dispose or client rebind: a pending retry would resume a binding that moved on. */
  cancel(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.replayPublished();
  }
}

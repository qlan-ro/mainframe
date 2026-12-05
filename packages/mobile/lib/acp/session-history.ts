import type { HistoryPageParams, HistorySearchResult } from '@qlan-ro/mainframe-types';
import { HISTORY_CONTAINERS, HISTORY_ITEMS, parseHistoryMeta, type HistoryState, type HistoryView } from './history';
import type { SessionAttachment } from './session-attachment';
import type { SessionTranscript } from './session-transcript';
import type { ChatSessionSink } from './session-types';

/**
 * Loads older transcript pages (`_mainframe.dev/history_page`) into the
 * accepted transcript and runs whole-chat search. One page is in flight at a
 * time; any replay, detach, connection change or clear invalidates the page in
 * flight, because the daemon's floor no longer describes the transcript held.
 */
export class SessionHistory {
  private generation = 0;
  private inFlight: Promise<boolean> | null = null;
  private loading = false;
  private error: string | undefined;

  constructor(
    private readonly chatId: string,
    private readonly attachment: SessionAttachment,
    private readonly transcript: SessionTranscript,
    private readonly sink: ChatSessionSink,
  ) {}

  /** Drops a page in flight and any load error — the transcript or connection it was issued against changed. */
  invalidate(): void {
    this.generation += 1;
    this.inFlight = null;
    this.error = undefined;
    if (this.loading) {
      this.loading = false;
      this.emit();
    }
  }

  /**
   * Loads one older page, or — with `untilItemId` — everything from the oldest
   * held item down to and including that item's container, in one request.
   * Resolves true when the page was applied (and the target is now held).
   */
  async load(untilItemId?: string): Promise<boolean> {
    if (untilItemId && this.transcript.hasItem(untilItemId)) return true;
    if (this.inFlight) {
      await this.inFlight.catch(() => false);
      return untilItemId ? this.load(untilItemId) : false;
    }
    const history = this.transcript.history;
    if (!this.attachment.subscribed || !history.hasMore || !history.floorItemId) return false;
    const pending = this.fetch(untilItemId);
    this.inFlight = pending;
    try {
      return await pending;
    } finally {
      if (this.inFlight === pending) this.inFlight = null;
    }
  }

  get canSearch(): boolean {
    return this.attachment.client?.mainframeCapabilities?.historySearch === true;
  }

  async search(query: string): Promise<HistorySearchResult> {
    if (!this.canSearch) throw new Error('History search unavailable');
    return this.attachment.requireClient().historySearch(this.chatId, query);
  }

  private async fetch(untilItemId?: string): Promise<boolean> {
    const client = this.attachment.requireClient();
    const generation = this.generation;
    const snapshot = this.attachment.capture();
    const stillCurrent = () => generation === this.generation && this.attachment.current(snapshot);
    this.loading = true;
    this.error = undefined;
    this.emit();
    try {
      // A stale answer means the daemon's floor moved under the request; re-read it and ask once more.
      for (let attempt = 0; attempt < 2; attempt++) {
        const floor = this.transcript.history.floorItemId;
        if (!floor) return false;
        const target = this.transcript.pageTarget;
        const params: HistoryPageParams = {
          sessionId: this.chatId,
          before: floor,
          containers: HISTORY_CONTAINERS,
          items: HISTORY_ITEMS,
          ...(untilItemId ? { untilItemId } : {}),
        };
        let stale = false;
        let applied = false;
        await client.historyPage(params, (page) => {
          if (!stillCurrent()) return;
          stale = page.stale === true;
          if (stale) return;
          const history = this.pageHistory(page, floor);
          applied = this.transcript.prepend(target, page.updates, history);
        });
        if (!stillCurrent()) return false;
        if (!stale) return applied && (!untilItemId || this.transcript.hasItem(untilItemId));
      }
      return false;
    } catch (error) {
      if (generation === this.generation) {
        this.error = error instanceof Error ? error.message : 'Could not load earlier messages';
      }
      throw error;
    } finally {
      if (generation === this.generation) {
        this.loading = false;
        this.emit();
      }
    }
  }

  /** The state a page leaves behind; a floor the page did not move keeps the context it already had. */
  private pageHistory(page: unknown, floor: string): HistoryState {
    const next = parseHistoryMeta(page) ?? { hasMore: false };
    const held = this.transcript.history;
    const moved = next.floorItemId !== undefined && next.floorItemId !== floor;
    if (next.contextItemIds !== undefined || moved || !held.contextItemIds) return next;
    return { ...next, contextItemIds: held.contextItemIds };
  }

  private emit(): void {
    const view: HistoryView = { ...this.transcript.history, loading: this.loading, error: this.error };
    this.sink.setHistory(view);
  }
}

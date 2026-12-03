import { noteScrollTrace } from '../thread/scroll-trace-events';
import type {
  HistoryPageResult,
  HistorySearchResult,
  HistoryState,
  HistoryWindow,
  ReplayCursor,
} from '@qlan-ro/mainframe-types';
import { useUiPrefs, usesMountedTranscript } from '@/store/ui-prefs';
import type { AcpSessionClientPort } from './acp-session-attachment-types';
import { pageLiveHistory } from './acp-history-page';
import { AroundWindow, type AroundResult, type AroundStep, type DetachedHistory } from './acp-history-around';

export type { DetachedHistory } from './acp-history-around';

export interface HistoryLoadState extends HistoryState {
  loading: boolean;
  error?: string;
  /** Set while the transcript shows a window around a target. `hasMore` then means "more above the window". */
  detached?: DetachedHistory;
}

/** What the history asks of the transcript store for windows: see `acp-plane-window-host.ts`. */
export interface HistoryWindowHost {
  /** The item the newest `turns` turns start at in the live window, or null when it holds no more. */
  newestPageStart(turns: number): string | null;
  /** Drops everything above `start` from the live window and shows the cut: a live update is invisible while away, but the screen must follow it once the reader is back. */
  trimTo(start: string): void;
  /** Shows a window around a target, or the same window cut again, with what continues it. */
  showWindow(result: AroundResult, more?: AroundStep[]): void;
  extendWindow(result: AroundResult, side: 'before' | 'after'): void;
  hideWindow(): void;
  windowHasItem(id: string): boolean;
  windowSpan(id: string): { before: number; after: number } | null;
}

interface HistoryHost extends HistoryWindowHost {
  chatId(): string;
  client(): AcpSessionClientPort;
  active(): boolean;
  changed(state: HistoryLoadState): void;
  prepend(page: HistoryPageResult): void;
  hasItem(id: string, floor?: string): boolean;
}

type PagingWindow = 'live' | 'detached';

export class AcpHistory {
  private state: HistoryLoadState = { hasMore: false, loading: false };
  private liveGeneration = 0;
  private aroundGeneration = 0;
  private readonly inFlight: Partial<Record<PagingWindow, Promise<boolean>>> = {};
  private aroundLoading: 'before' | 'after' | undefined;
  private aroundError: string | undefined;
  private readonly around: AroundWindow;

  constructor(private readonly host: HistoryHost) {
    this.around = new AroundWindow({
      chatId: () => host.chatId(),
      client: () => host.client(),
      active: () => host.active(),
      generation: () => this.aroundGeneration,
      begin: (side) => {
        this.aroundLoading = side;
        this.aroundError = undefined;
        this.host.changed(this.view());
      },
      fail: (generation, error) => {
        if (generation !== this.aroundGeneration) return;
        this.aroundError = error instanceof Error ? error.message : 'Could not load messages';
        this.host.changed(this.view());
      },
      end: (generation) => {
        if (generation !== this.aroundGeneration) return;
        this.aroundLoading = undefined;
        this.host.changed(this.view());
      },
      trimLive: () => (this.inFlight.live ? Promise.resolve(false) : this.track('live', this.trimLive())),
      show: (result, more) => {
        host.showWindow(result, more);
        this.host.changed(this.view());
      },
      extendShown: (result, side) => host.extendWindow(result, side),
      span: (id) => host.windowSpan(id),
      leave: () => this.returnToTail(),
      changed: () => this.host.changed(this.view()),
    });
  }

  invalidate(): void {
    this.liveGeneration += 1;
    delete this.inFlight.live;
    const aroundChanged = this.aroundLoading !== undefined || this.aroundError !== undefined;
    this.invalidateAround();
    if (this.state.loading) this.update({ ...this.state, loading: false });
    else if (aroundChanged) this.host.changed(this.view());
  }

  private invalidateAround(): void {
    this.aroundGeneration += 1;
    delete this.inFlight.detached;
    this.aroundLoading = undefined;
    this.aroundError = undefined;
  }

  reset(history?: HistoryState): void {
    this.invalidate();
    this.update({ hasMore: false, ...history, loading: false });
    // A window is a snapshot: a resync has changed what it was cut from.
    void this.around.resnapshot();
  }

  private view(): HistoryLoadState {
    const window = this.around.state;
    if (!window && this.aroundLoading) return { ...this.state, loading: true };
    if (!window) return this.state;
    return {
      hasMore: window.hasBefore,
      floorItemId: this.state.floorItemId,
      contextItemIds: window.contextItemIds,
      loading: this.aroundLoading === 'before',
      error: this.aroundError,
      detached: {
        hasBefore: window.hasBefore,
        hasAfter: window.hasAfter,
        loadingAfter: this.aroundLoading === 'after',
      },
    };
  }

  get isDetached(): boolean {
    return this.around.state !== null;
  }

  resnapshot(): void {
    void this.around.resnapshot();
  }

  window(cursor: ReplayCursor): HistoryWindow {
    const turns = useUiPrefs.getState().historyTurns;
    return cursor.type === 'revision' ? { floorItemId: this.state.floorItemId, turns } : { turns };
  }

  get loadGeneration(): number {
    return this.aroundGeneration;
  }

  isContextItem(id: string): boolean {
    if (this.around.state) return this.around.state.contextItemIds?.includes(id) ?? false;
    return this.host.hasItem(id) && !this.host.hasItem(id, this.state.floorItemId);
  }

  async search(query: string): Promise<HistorySearchResult> {
    const client = this.host.client();
    if (!client.historySearch) throw new Error('History search unavailable');
    return client.historySearch(this.host.chatId(), query);
  }

  async load(untilItemId?: string): Promise<boolean> {
    const window = this.around.state;
    if (untilItemId && (window ? this.host.windowHasItem(untilItemId) : this.holds(untilItemId))) return true;
    if (!window && !(untilItemId && this.canAround())) return this.loadLive(untilItemId);
    if (this.inFlight.detached) {
      await this.inFlight.detached;
      return untilItemId ? this.load(untilItemId) : false;
    }
    if (!this.host.active()) return false;
    if (!window && (!this.state.hasMore || !this.state.floorItemId)) return false;
    return this.track('detached', this.awayStep(untilItemId));
  }

  private holds(id: string): boolean {
    return this.host.hasItem(id, this.state.floorItemId);
  }

  private awayStep(untilItemId?: string): Promise<boolean> {
    if (!untilItemId) return this.around.extend('before');
    if (this.holds(untilItemId)) return Promise.resolve(this.returnToTail());
    return this.around.open(untilItemId);
  }

  private canAround(): boolean {
    if (!usesMountedTranscript(useUiPrefs.getState())) return false;
    const client = this.host.client();
    return client.mainframeCapabilities?.historyAround === true && typeof client.historyAround === 'function';
  }

  /** Scrolling down from a window: the next items, and from its end the way back to the live tail. */
  async loadLater(): Promise<boolean> {
    const window = this.around.state;
    if (!window) return false;
    if (this.inFlight.detached) {
      await this.inFlight.detached;
      return false;
    }
    if (!window.hasAfter) return this.returnToTail();
    if (!this.host.active()) return false;
    return this.track('detached', this.around.extend('after'));
  }

  returnToTail(): boolean {
    noteScrollTrace(this.host.chatId(), 'history.tail', Number(this.around.state !== null));
    if (!this.around.state) return false;
    this.around.state = null;
    this.invalidateAround();
    this.host.hideWindow();
    this.host.changed(this.view());
    return true;
  }

  private track(window: PagingWindow, pending: Promise<boolean>): Promise<boolean> {
    this.inFlight[window] = pending;
    return pending.finally(() => {
      if (this.inFlight[window] === pending) delete this.inFlight[window];
    });
  }

  trim(): Promise<boolean> {
    if (this.around.state || this.inFlight.live || this.inFlight.detached || !this.host.active()) {
      return Promise.resolve(false);
    }
    return this.track('live', this.trimLive()).catch(() => false);
  }

  private canTrim(): boolean {
    const client = this.host.client();
    const caps = client.mainframeCapabilities;
    return caps?.windowedHistory === true && caps.historyTrim === true && typeof client.historyTrim === 'function';
  }

  /**
   * The daemon serves a page only when `before` is its floor for this connection, so the floor is
   * raised there first (`history_trim`), and the window is cut only once that is done. A daemon that
   * cannot raise its floor keeps the window whole: cutting here alone would leave every later page
   * refused.
   */
  private async trimLive(): Promise<boolean> {
    if (!this.canTrim()) return false;
    const start = this.host.newestPageStart(useUiPrefs.getState().historyTurns);
    if (!start) return false;
    const client = this.host.client();
    const connection = client.connectionGeneration;
    const reply = await client.historyTrim!({ sessionId: this.host.chatId(), floorItemId: start });
    // The daemon's floor cannot be put back. A reload or a send that came meanwhile (the generation)
    // does not undo it, so the cut is made unless the connection itself changed (a new connection
    // starts from its own floor) or the window no longer holds that item.
    if (reply.stale || client !== this.host.client() || connection !== client.connectionGeneration) return false;
    if (!this.host.hasItem(start)) return false;
    this.host.trimTo(start);
    noteScrollTrace(this.host.chatId(), 'history.trim', start);
    this.state = { hasMore: true, floorItemId: start, loading: false };
    this.host.changed(this.view());
    return true;
  }

  private adoptFloor(page: HistoryPageResult): void {
    const id = page.floorItemId;
    if (!id || id === this.state.floorItemId || !this.host.hasItem(id, this.state.floorItemId)) return;
    this.host.trimTo(id);
    noteScrollTrace(this.host.chatId(), 'history.floor', id);
    this.state = { ...this.state, hasMore: page.hasMore, floorItemId: id };
  }

  /** Pages the live window whatever the reader is looking at: export and the sub-agent fallback read it, not a jump window. */
  async loadLive(untilItemId?: string): Promise<boolean> {
    if (untilItemId && this.holds(untilItemId)) return true;
    if (this.inFlight.live) {
      await this.inFlight.live;
      return untilItemId ? this.loadLive(untilItemId) : false;
    }
    if (!this.host.active() || !this.state.hasMore || !this.state.floorItemId) return false;
    return this.track('live', this.fetch(untilItemId));
  }

  get liveHistory(): HistoryState {
    return this.state;
  }

  private fetch(untilItemId?: string): Promise<boolean> {
    return pageLiveHistory(
      this.host,
      {
        state: () => this.state,
        generation: () => this.liveGeneration,
        update: (state) => this.update(state),
        adoptFloor: (page) => this.adoptFloor(page),
      },
      untilItemId,
    );
  }

  private update(state: HistoryLoadState): void {
    if (state.floorItemId !== this.state.floorItemId) {
      noteScrollTrace(this.host.chatId(), 'history.floor', state.floorItemId ?? '');
    }
    this.state = state;
    this.host.changed(this.view());
  }
}

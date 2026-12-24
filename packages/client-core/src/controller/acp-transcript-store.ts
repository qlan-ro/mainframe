/**
 * Owns the visible accumulator and every open full-replay stage's off-screen
 * accumulator, for one `AcpSessionPlane` (D4 client half, long-chat-and-
 * streaming plan task U2; per-window ownership, todo #385). A full replay
 * builds off-screen in its OWN fresh accumulator (`openStage(true)`) and is
 * published in one swap — no item ever mounts twice under two different
 * generations, and a second, overlapping full replay gets its own
 * accumulator rather than replacing the first one's. A cursor replay (and
 * ordinary live traffic) applies straight to the visible accumulator, exactly
 * as before — `ReplayStage` just carries that window's deferred state.
 */
import {
  AcpItemAccumulator,
  keyOf,
  type AccumulatedItem,
  type AcpItemAccumulatorOptions,
  type ApplyOutcome,
  type EntityKey,
} from '../transcript/view-model/acp-item-accumulator';
import type { PlanContent, SessionUpdate } from '@qlan-ro/mainframe-types';
import type { TurnRowInfo } from '../acp-turn-rows';
import { ReplayStage } from './acp-replay-stage';
import { newestPageStart } from './acp-window-trim';
import { TurnRowBook, type TurnRows } from './turn-row-book';
import { turnIdOf } from './turn-id';

export class AcpTranscriptStore {
  private visible: AcpItemAccumulator;
  /** Every still-open FULL stage — the only kind `resetAll()` must protect against a late, post-wipe publish. A cursor stage never touches `visible` through `publish()`, so it needs no bookkeeping here. */
  private readonly openFullStages = new Set<ReplayStage>();
  private readonly firstSeenAt = new Map<EntityKey, Date>();
  /**
   * A window around one item, shown instead of the live one while the reader is away from the tail.
   * `visible` keeps receiving every live frame meanwhile, so nothing is lost; leaving the window
   * shows it again.
   */
  private around: AcpItemAccumulator | null = null;
  /** What the daemon says of each turn the live window holds (todo #467); the window around a target keeps its own. */
  private visibleRows = new TurnRowBook();
  private aroundRows: TurnRowBook | null = null;

  /**
   * `resolveOptions` is called fresh every time a new accumulator is built
   * (construction, `openStage(true)`, `resetAll()`) rather than captured
   * once — the daemon's advertised capabilities are only known once a client
   * has attached, which happens after this store (owned by the plane) is
   * constructed.
   */
  constructor(private readonly resolveOptions: () => AcpItemAccumulatorOptions) {
    this.visible = new AcpItemAccumulator(resolveOptions());
  }

  /** The published accumulator — what `refreshMessages()`/gates/reconcile read. */
  get accumulator(): AcpItemAccumulator {
    return this.visible;
  }

  /** The session's plans, as the published accumulator holds them. */
  get plans(): PlanContent[] {
    return [...this.visible.session.plans.values()];
  }

  /** What the transcript shows: the window around a jump target while one is open, else the live window. */
  get shown(): AcpItemAccumulator {
    return this.around ?? this.visible;
  }

  get isAway(): boolean {
    return this.around !== null;
  }

  /** The live window's turns as the daemon describes them. */
  get turnRows(): TurnRows {
    return this.visibleRows.current;
  }

  /** The turns of what the transcript shows: the window around a target while one is open. */
  get shownTurnRows(): TurnRows {
    return (this.aroundRows ?? this.visibleRows).current;
  }

  /** Shows a snapshot window. `updates` are the frames of a `history_around` reply, `turnRows` its rows' infos. */
  openAround(updates: SessionUpdate[], turnRows: readonly TurnRowInfo[] = []): void {
    const window = new AcpItemAccumulator(this.resolveOptions());
    this.stampHistorical(window.prepend(updates));
    this.around = window;
    this.aroundRows = new TurnRowBook();
    this.aroundRows.addHistory(turnRows);
  }

  /** Adds a window above or below what the open snapshot holds. */
  extendAround(
    updates: SessionUpdate[],
    side: 'before' | 'after',
    turnRows: readonly TurnRowInfo[] = [],
  ): AccumulatedItem[] {
    if (!this.around) return [];
    const items = side === 'before' ? this.around.prepend(updates) : this.around.append(updates);
    this.stampHistorical(items);
    this.aroundRows?.addHistory(turnRows, side === 'before' ? 'above' : 'below');
    return items;
  }

  closeAround(): void {
    // The window's rows are no longer shown: forget the stamps of those the live window does not hold.
    for (const item of this.around?.itemsInOrder ?? []) {
      const key = keyOf(item);
      if (!this.visible.hasKey(key)) this.firstSeenAt.delete(key);
    }
    this.around = null;
    this.aroundRows = null;
  }

  /** The item the newest page of `turns` turns starts at in the live window, or null when it holds no more. */
  newestPageStart(turns: number, mayStartAt?: (messageId: string) => boolean): string | null {
    return newestPageStart(this.visible.itemsInOrder, turns, mayStartAt);
  }

  /** Drops everything above `start` from the live window, and the stamps of what went. */
  trimTo(start: string): void {
    for (const key of this.visible.trimBefore(start)) this.firstSeenAt.delete(key);
    this.visibleRows.retain(new Set(this.visible.itemsInOrder.flatMap((item) => turnIdOf(item) ?? [])));
  }

  /**
   * A turn row's info, applied where its items go: a full stage's own book, or
   * the live one (a cursor stage's rows and every live `turn_update`).
   */
  applyTurnRow(info: TurnRowInfo, stage: ReplayStage | null): void {
    (stage?.full ? stage.turnRows : this.visibleRows).apply(info);
  }

  /**
   * A new replay window opened — the window (via its coordinator) owns the returned stage from here on.
   * A resume resends every current plan, so a cursor window drops the plans it would otherwise keep.
   */
  openStage(full: boolean): ReplayStage {
    if (!full) this.visible.session.plans.clear();
    const accumulator = full ? new AcpItemAccumulator(this.resolveOptions()) : null;
    accumulator?.setReplaying(true);
    const stage = new ReplayStage(full, accumulator);
    if (full) this.openFullStages.add(stage);
    return stage;
  }

  /**
   * Applies one frame to its routed window's own storage. A full stage
   * applies to its own accumulator regardless of status, so an aborted
   * window keeps absorbing (and discarding) its remaining frames instead of
   * ever falling through to `visible`. Anything else — a cursor stage, or no
   * stage at all — applies straight to `visible`, marked replay-origin only
   * while a cursor stage is routing it.
   */
  apply(update: SessionUpdate, stage: ReplayStage | null): ApplyOutcome {
    if (stage?.full) return stage.accumulator!.apply(update);
    this.visible.setReplaying(stage !== null && !stage.full);
    return this.visible.apply(update);
  }

  /**
   * Swaps an open full stage's accumulator in as `visible` — one reference
   * swap, no per-item copy — and returns its items for the single
   * `transcript.updated` dispatch. A no-op (returns `null`) for a cursor
   * stage, or a stage that already published/discarded: a duplicate or stale
   * `completeReplay` call dispatches nothing.
   */
  publish(stage: ReplayStage): AccumulatedItem[] | null {
    if (stage.status !== 'open' || !stage.full) return null;
    this.visible = stage.accumulator!;
    this.visibleRows = stage.turnRows;
    // The published accumulator must stop marking new items replay-origin
    // the instant it goes live, or every subsequently-created item (every
    // chat full-replays on attach) gets an explicit `complete` status
    // forever, and a later streaming item's own final block pops instead
    // of animating (finding 2 of the independent review).
    this.visible.setReplaying(false);
    this.firstSeenAt.clear();
    stage.status = 'published';
    this.openFullStages.delete(stage);
    return this.visible.itemsInOrder;
  }

  /** The staged work is thrown away — an aborted or daemon-aborted window. Idempotent; the visible transcript is untouched. */
  discard(stage: ReplayStage): void {
    if (stage.status !== 'open') return;
    stage.status = 'discarded';
    this.openFullStages.delete(stage);
  }

  /** A real server-side wipe (`transcript_cleared`) or the legacy reset-at-reply path. A full window already staging keeps absorbing its remaining frames (its accumulator object is untouched) but can never publish pre-wipe content — `publish()`'s status check now fails it. */
  resetAll(): void {
    this.visible = new AcpItemAccumulator(this.resolveOptions());
    this.visibleRows = new TurnRowBook();
    this.firstSeenAt.clear();
    for (const stage of this.openFullStages) stage.status = 'discarded';
    this.openFullStages.clear();
  }

  /** An older history page: its items above the live window's, its rows' infos into the live book. */
  prepend(updates: SessionUpdate[], turnRows: readonly TurnRowInfo[] = []): AccumulatedItem[] {
    const items = this.visible.prepend(updates);
    this.stampHistorical(items);
    this.visibleRows.addHistory(turnRows);
    return items;
  }

  /** History is not new: its items carry the oldest stamp, so none of it plays a mount animation. */
  private stampHistorical(items: AccumulatedItem[]): void {
    let oldest = 0;
    for (const date of this.firstSeenAt.values()) oldest = Math.min(oldest, date.getTime());
    for (const item of items) this.firstSeenAt.set(keyOf(item), new Date(oldest));
  }

  /** Stamps (and remembers) the first time this entity was seen, for `convertAcpItems`'s per-item mount timestamp. */
  firstSeenAtOf(key: EntityKey, now: () => Date): Date {
    const existing = this.firstSeenAt.get(key);
    if (existing) return existing;
    const stamped = now();
    this.firstSeenAt.set(key, stamped);
    return stamped;
  }
}

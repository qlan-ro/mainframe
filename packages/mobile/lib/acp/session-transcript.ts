import { transcriptBenchEnabled, transcriptProbe } from '../../gallery/transcript-bench/probe';
import type {
  HistoryWindow,
  QueuedMessageRef,
  ResumeSessionResponse,
  RevisionCursor,
  SessionUpdate,
} from '@qlan-ro/mainframe-types';
import { MAINFRAME_META_NAMESPACE, RevisionCursorSchema } from '@qlan-ro/mainframe-types';
import { HISTORY_CONTAINERS, HISTORY_ITEMS, parseHistoryMeta, type HistoryState } from './history';
import { AcpItemAccumulator } from './item-accumulator';
import { createDestination, wasCancelled, type Destination } from './transcript-destination';
import { itemIdOf } from './item-creation';
import { parseItemMeta } from './parse-item-meta';
import { projectDisplayMessages } from './project-display';
import { ProjectionCache } from './projection-cache';
import type { ReplayCursor } from './facade-client';
import type { ResumeDelivery, ResumeDeliveryContext, ResumeOutcome } from './resume-delivery-types';
import type { ChatSessionSink, TranscriptPublication } from './session-types';

interface ReplayWindow {
  destination: Destination;
  full: boolean;
  previous: Destination;
  cursor: string | null;
  replyCursor: RevisionCursor | null;
  replyHistory: HistoryState | undefined;
}

export class SessionTranscript {
  private readonly projection = new ProjectionCache();
  private strict = false;
  private revisions = false;
  private windowed = false;
  private lazyImages = false;
  private accepted = createDestination(this.strict);
  private readonly windows = new Map<ResumeDelivery, ReplayWindow>();
  loaded = false;
  private allowEmpty = false;

  constructor(
    private readonly chatId: string,
    private readonly sink: ChatSessionSink,
  ) {}

  get replaying(): boolean {
    return this.windows.size > 0;
  }

  /**
   * With revision cursors only the durable revision resumes a chat: an item
   * cursor would drop later edits to the settled item, so a revision-capable
   * daemon without a held revision gets a full replay instead.
   */
  get cursor(): ReplayCursor {
    if (this.revisions) {
      const revision = this.accepted.revision;
      return revision ? { type: 'revision', epoch: revision.epoch, revision: revision.revision } : { type: 'start' };
    }
    return this.accepted.cursor ? { type: 'item', itemId: this.accepted.cursor } : { type: 'start' };
  }
  /** Whether the accepted transcript's latest turn was stopped by the user. */
  get interrupted(): boolean {
    return wasCancelled(this.accepted);
  }
  get runState(): TranscriptPublication['runState'] {
    return this.accepted.runState;
  }

  /**
   * The resume `window` meta: the newest containers (bounded in items too), or
   * the floor a revision resume must keep together with the ancestor cards the
   * daemon supplied as context for it. A daemon without item paging ignores
   * `items` and `contextItemIds`.
   */
  windowFor(cursor: ReplayCursor): HistoryWindow | undefined {
    if (!this.windowed) return undefined;
    if (cursor.type !== 'revision') return { containers: HISTORY_CONTAINERS, items: HISTORY_ITEMS };
    const { floorItemId, contextItemIds } = this.accepted.history;
    return { floorItemId, ...(contextItemIds ? { contextItemIds } : {}), items: HISTORY_ITEMS };
  }

  get history(): HistoryState {
    return this.accepted.history;
  }

  configure(options: { strict: boolean; revisions: boolean; windowed: boolean; lazyImages?: boolean }): void {
    this.strict = options.strict;
    this.revisions = options.revisions;
    this.windowed = options.windowed;
    this.lazyImages = options.lazyImages === true;
    this.accepted.accumulator.setStrictCreation(options.strict);
  }

  begin(delivery: ResumeDelivery, cursor: ReplayCursor, response: ResumeSessionResponse): void {
    const meta = response._meta?.[MAINFRAME_META_NAMESPACE] as
      { fullReplay?: boolean; itemCount?: number; cursor?: unknown; history?: unknown } | undefined;
    const full = cursor.type === 'start' || meta?.fullReplay === true;
    const guarded =
      full && this.loaded && this.accepted.accumulator.size > 0 && meta?.itemCount === 0 && !this.allowEmpty;
    const destination = full ? createDestination(this.strict) : this.accepted;
    destination.accumulator.setReplaying(true);
    const atomic = full && delivery.replayComplete;
    const reply = RevisionCursorSchema.safeParse(meta?.cursor);
    this.windows.set(delivery, {
      destination,
      full,
      previous: this.accepted,
      cursor: this.accepted.cursor,
      replyCursor: reply.success ? { epoch: reply.data.epoch, revision: reply.data.revision } : null,
      replyHistory: this.windowed ? parseHistoryMeta(meta?.history) : undefined,
    });
    if (full && !atomic && !guarded) this.accepted = destination;
  }

  private target(context?: ResumeDeliveryContext): Destination | undefined {
    if (!context) return this.accepted;
    if (context.kind === 'discard') return undefined;
    const window = this.windows.get(context.delivery);
    return window?.destination;
  }

  apply(update: SessionUpdate, context?: ResumeDeliveryContext) {
    const destination = this.target(context);
    if (!destination) return { live: false, changed: false, needsReplay: false };
    const result = destination.accumulator.apply(update);
    if (result.created) this.stamp(destination, itemIdOf(update));
    if (update.sessionUpdate === 'state_update') {
      destination.runState = update.state === 'idle' ? 'idle' : 'running';
    }
    const live = destination === this.accepted;
    if (live && !this.hasAcceptedReplay()) this.settleCursor(destination);
    return { ...result, live };
  }

  queue(refs: QueuedMessageRef[], context?: ResumeDeliveryContext): boolean {
    const destination = this.target(context);
    if (!destination) return false;
    destination.queue = refs;
    return destination === this.accepted;
  }

  finish(delivery: ResumeDelivery, outcome: ResumeOutcome): boolean {
    const window = this.windows.get(delivery);
    if (!window) return false;
    this.windows.delete(delivery);
    window.destination.accumulator.setReplaying(false);
    if (outcome !== 'complete') {
      if (!window.full) this.accepted.cursor = window.cursor;
      return false;
    }
    const empty =
      window.full &&
      this.loaded &&
      window.previous.accumulator.size > 0 &&
      window.destination.accumulator.size === 0 &&
      !this.allowEmpty;
    if (empty) {
      window.previous.revision = null;
      if (this.accepted !== window.previous) {
        this.accepted = window.previous;
        this.publish();
      }
      return true;
    }
    this.accepted = window.destination;
    if (window.replyCursor) this.accepted.revision = window.replyCursor;
    if (window.replyHistory) this.accepted.history = window.replyHistory;
    this.settleCursor(this.accepted);
    this.loaded = true;
    this.allowEmpty = false;
    this.publish();
    return true;
  }

  discard(delivery: ResumeDelivery): void {
    const window = this.windows.get(delivery);
    window?.destination.accumulator.setReplaying(false);
    this.windows.delete(delivery);
  }

  /** `_mainframe.dev/cursor`: the daemon confirms we hold every change through `cursor` (same epoch only). */
  advanceRevision(cursor: RevisionCursor): void {
    const held = this.accepted.revision;
    if (!held) return;
    if (held.epoch !== cursor.epoch) this.accepted.revision = null;
    else if (cursor.revision > held.revision) {
      this.accepted.revision = { epoch: cursor.epoch, revision: cursor.revision };
    }
  }

  /** The log rotated (resync, missing item, clear): the held revision no longer maps to a resumable boundary. */
  clearRevision(): void {
    this.accepted.revision = null;
  }

  clear(): void {
    this.windows.clear();
    this.accepted = createDestination(this.strict);
    this.allowEmpty = true;
    this.publish();
  }

  /**
   * Whether the item is held as transcript content: at or after the floor. An
   * ancestor task card ahead of the floor is only context for the children
   * that follow it, so the children before the floor are not held with it.
   */
  hasItem(id: string): boolean {
    const { accumulator, history } = this.accepted;
    const position = accumulator.indexOf(id);
    if (position < 0) return false;
    return position >= (history.floorItemId ? accumulator.indexOf(history.floorItemId) : -1);
  }

  /** Held only as context before the floor of a window that still has earlier items. */
  isContextItem(id: string): boolean {
    return this.accepted.history.hasMore && this.accepted.accumulator.has(id) && !this.hasItem(id);
  }

  /** Identifies the transcript content an older-page request was issued against. */
  get pageTarget(): object {
    return this.accepted;
  }

  /**
   * Prepends an older page to the content `target` named. A page for content
   * that has since been replaced (full replay, clear) or that is mid-replay is
   * refused, so it can never land in a transcript the daemon's floor no longer
   * describes. Throws, leaving the transcript untouched, on an incomplete page.
   */
  prepend(target: object, updates: SessionUpdate[], history: HistoryState): boolean {
    if (target !== this.accepted || this.hasAcceptedReplay()) return false;
    const destination = this.accepted;
    // An item with no timestamp of its own must never read as newer than what is already shown.
    const oldest = this.messages(destination)[0]?.timestamp ?? new Date().toISOString();
    const added = destination.accumulator.prepend(updates);
    for (const item of added) {
      if (!destination.firstSeen.has(item.id)) destination.firstSeen.set(item.id, oldest);
    }
    destination.history = history;
    this.publish();
    return true;
  }

  refresh(): void {
    const start = transcriptBenchEnabled ? performance.now() : 0;
    const messages = this.messages(this.accepted);
    if (transcriptBenchEnabled) transcriptProbe.current?.projection(performance.now() - start);
    this.sink.setMessages(messages);
  }

  private publish(): void {
    this.sink.publishTranscript({
      messages: this.messages(this.accepted),
      runState: this.accepted.runState,
      historyLoaded: this.loaded,
      history: this.accepted.history,
    });
  }

  private messages(destination: Destination) {
    return projectDisplayMessages(
      {
        chatId: this.chatId,
        items: destination.accumulator.itemsInOrder,
        queued: destination.queue,
        firstSeenAt: (id) => destination.firstSeen.get(id)!,
        lazyToolImages: this.lazyImages,
        interrupted: wasCancelled(destination),
      },
      this.projection,
    );
  }

  private stamp(destination: Destination, id: string | undefined): void {
    if (id !== undefined && !destination.firstSeen.has(id)) destination.firstSeen.set(id, new Date().toISOString());
  }

  private hasAcceptedReplay(): boolean {
    return [...this.windows.values()].some((window) => window.destination === this.accepted);
  }

  private settleCursor(destination: Destination): void {
    const items = destination.accumulator.itemsInOrder;
    if (destination.cursor && !items.some((item) => item.id === destination.cursor)) destination.cursor = null;
    if (destination.accumulator.latestTurnState?.state !== 'idle') return;
    const settled = items.filter((item) =>
      item.kind === 'tool-call'
        ? ['completed', 'failed', 'cancelled'].includes(item.status ?? '')
        : parseItemMeta(item).streaming !== true,
    );
    destination.cursor = settled.at(-1)?.id ?? null;
  }
}

/**
 * Decides what each `session/resume` window's buffered frames mean once its
 * reply arrives, and routes frames while a request is in flight. ACP sends a
 * resume's history, `replay_complete` and current state before the reply, so
 * every frame the session receives meanwhile is held by the oldest window
 * (`acp-replay-window.ts`) and applied in one pass when that window's reply
 * settles it: a full replay into its own off-screen stage, a cursor catch-up
 * onto the visible transcript, and a state-only resume or a refused empty
 * replay as live frames.
 */
import type { ReplayCursor, SessionUpdate } from '@qlan-ro/mainframe-types';
import type { TurnRowInfo } from '@qlan-ro/mainframe-client-core';
import {
  ReplayCancelledError,
  ReplayWindow,
  ReplayWindowFifo,
  type ReplayFrame,
} from '@qlan-ro/mainframe-client-core/controller/acp-replay-window';
import type { ReplayStage } from '@qlan-ro/mainframe-client-core/controller/acp-replay-stage';
import type { ResumeOptions, ResumeReplyMeta } from '@qlan-ro/mainframe-client-core/controller/acp-resume-request';
import type { ChatStateEvent } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';

/** The two generations a window is tagged with when its request goes out. */
export interface WindowIdentity {
  generation: number;
  connectionGeneration: number;
}

/** Where the frame being applied goes, and the send count when it arrived; a live frame has neither. */
export interface ReplayFlush {
  readonly stage: ReplayStage | null;
  readonly sendRevision?: number;
}

export interface ReplayCoordinatorHost {
  getChatId(): string;
  sendRevision(): number | undefined;
  dispatch(event: ChatStateEvent): void;
  hasAccumulatedItems(): boolean;
  beginReplay(opts: { full: boolean }): ReplayStage;
  completeReplay(stage: ReplayStage): void;
  discardReplay(stage: ReplayStage): void;
  /** One frame, applied wherever `currentFlush()` routes it. */
  applyUpdate(update: SessionUpdate): void;
  applyTurnRow(info: TurnRowInfo): void;
  /** True from the moment a `resume()` starts until its window settles (attachment-owned). */
  isResumePending(): boolean;
  /** The frames of a request that timed out were dropped, and the daemon has now sent the last of them. */
  replayMissed(): void;
}

export class ReplayWindowCoordinator {
  private readonly fifo = new ReplayWindowFifo();
  private hasAttachedOnce = false;
  /** The stage a settling window's frames apply through, how many items they created, and the current frame's send count. */
  private flushing: { stage: ReplayStage | null; created: number; sendRevision?: number } | null = null;

  constructor(private readonly host: ReplayCoordinatorHost) {}

  /** A first-ever attach needs a full replay; a switch-back resumes from the settled cursor instead. */
  get hasAttached(): boolean {
    return this.hasAttachedOnce;
  }

  /** A request timed out and its replay may still be coming: nothing reaches the transcript until it ends. */
  get isAbsorbingExpired(): boolean {
    return this.fifo.front()?.expired === true;
  }

  hasOpenWindow(): boolean {
    return this.fifo.front()?.status === 'open';
  }

  /** Where a frame applies right now: the settling window's stage, else nowhere special (live). */
  currentFlush(): ReplayFlush {
    return this.flushing ?? { stage: null };
  }

  /** Called just before the request goes out, so its first frame already has a window. */
  open(requested: ReplayCursor | undefined, ids: WindowIdentity): ReplayWindow {
    this.cancelStaleConnection(ids.connectionGeneration);
    this.fifo.dropExpired();
    const window = new ReplayWindow(requested, ids.generation, ids.connectionGeneration);
    this.fifo.push(window);
    return window;
  }

  /** Holds `update` for the window receiving this session's frames; `false` means apply it live. */
  bufferUpdate(update: SessionUpdate): boolean {
    const window = this.fifo.front();
    if (!window) return false;
    if (update.sessionUpdate === 'replay_complete') {
      window.historyComplete = true;
      if (window.expired && this.fifo.remove(window)) this.host.replayMissed();
      return true;
    }
    window.hold({ update, sendRevision: this.host.sendRevision() });
    return true;
  }

  bufferTurnRow(row: TurnRowInfo): boolean {
    const window = this.fifo.front();
    if (!window) return false;
    window.hold({ row });
    return true;
  }

  /** A `turn_rows` snapshot starts here: frames already buffered were in flight before the replay. */
  markSnapshotStart(): void {
    const window = this.fifo.front();
    if (window) window.snapshotStart = window.frames.length;
  }

  /** The reply for `window`, in its own frame handler. A window already drained or aborted drops its frames. */
  settle(window: ReplayWindow, meta: ResumeReplyMeta, opts: ResumeOptions): void {
    if (!this.fifo.remove(window) || window.status === 'aborted') return;
    try {
      this.publish(window, meta, opts);
      window.settleResolve();
    } catch (error) {
      window.settleReject(error);
    }
  }

  /**
   * The request failed. A client-side timeout on a still-live connection may
   * leave the replay streaming, so that window absorbs until its
   * `replay_complete` (or the next request); any other failure drops it now.
   */
  fail(window: ReplayWindow, error: unknown, stillStreaming: boolean): void {
    window.abort(error);
    if (stillStreaming && window.asksForHistory && !window.historyComplete) {
      window.expired = true;
      return;
    }
    this.fifo.remove(window);
  }

  /** A resync superseded the oldest open window; it keeps absorbing its frames until its reply. */
  abortOpenWindow(): boolean {
    const front = this.fifo.front();
    if (!front || front.status !== 'open') return false;
    front.abort(new ReplayCancelledError(`[acp-session] a newer replay superseded ${this.host.getChatId()}`));
    return true;
  }

  /** A gap on the same socket, or a wipe: every open window is superseded but keeps absorbing until its reply. */
  abortOpenWindows(cause: 'gap' | 'wipe'): void {
    for (const window of this.fifo.openWindows()) {
      window.abort(
        new ReplayCancelledError(`[acp-session] a ${cause} superseded a replay for ${this.host.getChatId()}`),
      );
    }
  }

  /** A detach, dispose or client rebind: no reply reaches this binding again. */
  cancelAll(): void {
    for (const window of this.fifo.drain()) {
      window.abort(new ReplayCancelledError(`[acp-session] replay for ${this.host.getChatId()} was cancelled`));
    }
  }

  /** A new socket: windows sent on the old one never get their reply. */
  cancelStaleConnection(currentConnectionGeneration: number): void {
    for (const window of this.fifo.drainStale(currentConnectionGeneration)) {
      window.abort(new ReplayCancelledError(`[acp-session] the connection for ${this.host.getChatId()} reconnected`));
    }
  }

  /** Counts the items a settling window's frames create, for the `itemCount` cross-check (advisory only). */
  recordApplyOutcome(outcome: { created: boolean }): void {
    if (this.flushing && outcome.created) this.flushing.created += 1;
  }

  /** An unknown-id frame with no creation marker. Redundant with an in-flight replay, which resolves it. */
  routeNeedsReplay(requestResync: () => void): void {
    if (this.host.isResumePending()) {
      console.warn(`[acp-session] needs-replay for ${this.host.getChatId()} while a resume is pending — ignoring`);
      return;
    }
    requestResync();
  }

  private publish(window: ReplayWindow, meta: ResumeReplyMeta, opts: ResumeOptions): void {
    const requested = window.requested;
    if (requested === undefined) {
      this.flush(window.frames, null);
      return;
    }
    const full = requested.type === 'start' || meta.fullReplay;
    if (full && this.isRefused(meta.itemCount, opts)) {
      this.dispatchRefused();
      this.flush(window.frames, null);
      return;
    }
    // After the guard: the first full replay stays un-refusable, and the guard reads this flag.
    if (full) this.hasAttachedOnce = true;
    const stage = this.host.beginReplay({ full });
    stage.replyCursor = meta.cursor;
    let created = 0;
    try {
      created = this.flush(full ? window.snapshotFrames : window.frames, stage);
    } catch (error) {
      this.host.discardReplay(stage);
      throw error;
    }
    if (full) this.warnOnItemCountMismatch(meta.itemCount, created);
    this.host.completeReplay(stage);
  }

  private flush(frames: readonly ReplayFrame[], stage: ReplayStage | null): number {
    this.flushing = { stage, created: 0 };
    try {
      for (const frame of frames) {
        if (!('update' in frame)) {
          this.host.applyTurnRow(frame.row);
          continue;
        }
        this.flushing.sendRevision = frame.sendRevision;
        this.host.applyUpdate(frame.update);
      }
      return this.flushing.created;
    } finally {
      this.flushing = null;
    }
  }

  /**
   * An empty full replay of a transcript already held is refused: "empty" can
   * mean "no history session yet", never a reason to blank a populated
   * thread. A wipe (`bypassGuard`) always wins.
   */
  private isRefused(itemCount: number | null, opts: ResumeOptions): boolean {
    return !opts.bypassGuard && itemCount === 0 && this.hasAttachedOnce && this.host.hasAccumulatedItems();
  }

  private dispatchRefused(): void {
    console.warn(`[acp-session] refused an empty full replay for ${this.host.getChatId()}`);
    this.host.dispatch({ type: 'history.refresh.refused' });
  }

  private warnOnItemCountMismatch(itemCount: number | null, created: number): void {
    if (itemCount !== null && itemCount !== created) {
      console.warn(
        `[acp-session] resume itemCount mismatch for ${this.host.getChatId()}: expected ${itemCount}, created ${created}`,
      );
    }
  }
}

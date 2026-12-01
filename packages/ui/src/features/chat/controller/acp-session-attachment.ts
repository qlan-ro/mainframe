import { NotSentError } from '@/lib/daemon/not-sent-error';
import {
  HistoryStateSchema,
  MAINFRAME_META_NAMESPACE,
  RevisionCursorSchema,
  type RevisionCursor,
} from '@qlan-ro/mainframe-types';
import { z } from 'zod';
import type { ReplayCursor } from '../../../lib/daemon/acp-client';
import { AcpSessionCapabilities } from './acp-session-capabilities';
import { FullReplayRetry, type FullReplayTrigger } from './acp-full-replay';
import { ReplayCancelledError } from './acp-replay-window';
import { ReplayWindowCoordinator } from './acp-replay-coordinator';
import { SnapshotRejectionRecovery } from './acp-snapshot-rejection';
import { wireAcpSessionListeners } from './acp-session-listeners';
import type { ApplyOutcome } from '../view-model/acp-item-accumulator';
import type { ReplayStage } from './acp-replay-stage';
import type { AcpSessionAttachmentHost, AcpSessionClientPort } from './acp-session-attachment-types';

export type { AcpSessionAttachmentHost, AcpSessionClientPort } from './acp-session-attachment-types';

const ResumeMetaSchema = z
  .object({
    itemCount: z.number().int().optional(),
    fullReplay: z.boolean().optional(),
    cursor: RevisionCursorSchema.optional(),
    history: HistoryStateSchema.optional(),
  })
  .loose();

export class AcpSessionAttachment {
  private client: AcpSessionClientPort | null = null;
  private readonly capabilities = new AcpSessionCapabilities({
    dispatch: (event) => this.host.dispatch(event),
    isDisposed: () => this.host.isDisposed(),
  });
  private readonly unsubscribe: Array<() => void> = [];
  private subscribed = false;
  private confirmedConnectionGeneration: number | null = null;
  /** Bumped on every (re)subscribe, `detach()`, `dispose()`, and a genuine client rebind — `resume()` captures it before its round trip and treats a mismatch on return as "this attachment moved on; drop the reply." */
  private generation = 0;
  /** The client's `connectionGeneration` last observed when (re)wiring listeners — tells a live-socket gap (unchanged) apart from a reconnect (bumped); only the latter invalidates a queued window outright (finding 1). */
  private observedConnectionGeneration = 0;
  /** Counts overlapping `resume()` calls — two CAN be genuinely in flight (a gap resume racing an attach), and a boolean's `finally` would have the first to settle wrongly clear pending status for the one still running (finding 5). */
  private resumePendingCount = 0;
  /** D4: the window FIFO and the legacy/staged reply continuation. */
  private readonly replay = new ReplayWindowCoordinator({
    getChatId: () => this.host.getChatId(),
    dispatch: (event) => this.host.dispatch(event),
    hasAccumulatedItems: () => this.host.hasAccumulatedItems(),
    resetAccumulator: () => this.host.resetAccumulator(),
    beginReplay: (opts) => this.host.beginReplay(opts),
    completeReplay: (opts) => this.host.completeReplay(opts),
    discardReplay: (opts) => this.host.discardReplay(opts),
    isResumePending: () => this.resumePendingCount > 0,
  });
  /** One full replay at a time, for both the resync and the wipe trigger (T40). */
  private readonly fullReplay = new FullReplayRetry(
    (opts) => this.reattach(opts),
    () => this.host.getChatId(),
    { hasOpenWindow: () => this.replay.hasOpenWindow(), abortOpenWindow: () => this.replay.abortOpenWindow() },
  );

  /** A snapshot message that could not be read (todo #467): aborts its replay, retries a bounded number of times. */
  private readonly rejection = new SnapshotRejectionRecovery({
    getChatId: () => this.host.getChatId(),
    abortOpenReplay: () => this.replay.abortOpenWindow(),
    resume: () => void this.resumeFromGap(),
  });

  constructor(private readonly host: AcpSessionAttachmentHost) {}

  get currentClient(): AcpSessionClientPort | null {
    return this.client;
  }

  get hasLiveSubscription(): boolean {
    return (
      this.subscribed &&
      this.resumePendingCount === 0 &&
      this.client !== null &&
      this.client.connected !== false &&
      this.confirmedConnectionGeneration === this.client.connectionGeneration
    );
  }

  get canPageHistory(): boolean {
    return this.subscribed && this.resumePendingCount === 0 && !this.replay.hasOpenWindow();
  }

  /** Capability binding survives dormancy independently of transcript subscriptions. */
  bindClient(client: AcpSessionClientPort): void {
    if (this.client === client) {
      this.capabilities.bind(client);
      return;
    }
    if (this.subscribed) {
      this.detachListeners();
      this.cancelAllReplays();
    }
    this.host.invalidateHistory?.();
    this.confirmedConnectionGeneration = null;
    this.client = client;
    this.capabilities.bind(client);
    this.generation += 1;
    if (this.subscribed) this.wireListeners(client);
  }

  /** Bind to the shared per-profile client and full-replay this chat. Idempotent per client. */
  async attach(client: AcpSessionClientPort): Promise<void> {
    this.bindClient(client);
    this.subscribeIfNeeded();
    await this.resume({ type: 'start' });
  }

  /** Resume the live stream after a view switches back to this chat. */
  async reactivate(client: AcpSessionClientPort, retryHistory = false): Promise<void> {
    this.bindClient(client);
    if (this.subscribed && !retryHistory) return;
    this.subscribeIfNeeded();
    const generation = this.generation;
    const cursor = this.replay.hasAttached
      ? this.host.nextReplayFrom(client.mainframeCapabilities ?? null)
      : ({ type: 'start' } as const);
    try {
      await this.resume(retryHistory ? { type: 'start' } : cursor, { historyRetry: retryHistory ? true : undefined });
    } catch (error) {
      if (!(error instanceof ReplayCancelledError) && this.generation === generation) {
        this.detach();
        this.host.dispatch({ type: 'history.failed', error });
      }
      throw error;
    }
  }

  /** Drop this session's live stream (D2 dormancy) — tells the daemon, stops listening, keeps `client` bound for prompt/cancel/reply. */
  detach(): void {
    if (!this.subscribed) return;
    this.cancelAllReplays();
    this.client?.detach(this.host.getChatId());
    this.detachListeners();
    this.subscribed = false;
    this.confirmedConnectionGeneration = null;
    this.generation += 1;
  }

  /**
   * Full re-replay of the current transcript (e.g. after a server-side
   * wipe, or a resync's cache-eviction signal). `wipe` (default `true`, the
   * historical behavior every existing caller relies on) bypasses the
   * empty-refresh guard — a server-initiated wipe must win regardless of
   * what the guard's inputs say; a resync (`wipe: false`) is subject to it.
   * Without staged replay there is no off-screen staging to make skipping
   * the pre-reset safe, so `wipe` also decides whether this call pre-resets
   * before the round trip. `trigger` carries through to `resume()`'s
   * backoff-reset decision (findings 3, 6, `acp-full-replay.ts`).
   */
  async reattach(opts: { wipe?: boolean; trigger?: FullReplayTrigger; segmentId?: string } = {}): Promise<void> {
    if (!this.subscribed) return;
    const wipe = opts.wipe ?? true;
    if (!this.stagedReplaySupported()) {
      this.host.resetSettledCursor();
      this.host.resetAccumulator();
    }
    await this.resume(
      { type: 'start' },
      {
        bypassGuard: wipe,
        suppressBackoffReset: opts.trigger === 'needs-replay',
        historyRetry: opts.segmentId,
      },
    );
  }

  /**
   * No-op while detached — same reasoning as `reattach()`. A gap fires for two reasons the client can't tell apart on its own: a live-socket heartbeat/sequence gap, or a dead-and-reconnected socket. Only the latter invalidates a queued window outright — its `resume()` went out on a connection that no longer exists, so its marker can never arrive, and leaving it queued would let the NEXT marker (meant for whatever this gap resume opens) close it instead, discarding the new window's staging through the shared slot (finding 1). A live gap keeps today's behavior: the open window(s) are aborted but stay queued, absorbing frames until their own marker arrives — a gap resuming the live cursor must not swallow `FullReplayRetry`'s own, unrelated armed retry.
   */
  async resumeFromGap(): Promise<void> {
    if (!this.subscribed || this.host.isDisposed() || !this.replay.hasAttached) return;
    const observedBefore = this.observedConnectionGeneration;
    this.syncConnectionGeneration();
    // `syncConnectionGeneration()` only drains when the generation actually
    // moved; an unchanged generation means THIS is a live-socket gap on the
    // connection already reconciled against, which still gets today's
    // absorb-until-marker treatment rather than a drain.
    if (this.requireClient().connectionGeneration === observedBefore) {
      this.replay.abortOpenWindowsOnGap();
    }
    const cursor = this.host.nextReplayFrom(this.requireClient().mainframeCapabilities ?? null);
    try {
      await this.resume(cursor);
    } catch {
      console.warn('[acp-session] resume-on-gap failed', this.host.getChatId());
    }
  }

  /**
   * The single choke point for reconciling a reconnect THIS attachment has not yet been told about via its own `onGap` (re-review LOW): a loader's `ensureConnected()` elsewhere lands a new connection, and its `notifyGap` can lag by up to the client's own backoff. Called before routing any frame (`acp-session-listeners.ts`'s `onSessionUpdate`) and before `AcpSessionPlane.sendPrompt()` — both can otherwise land fresh, post-reconnect traffic on a stale window's own stage (routed via `currentReplayStage()`), invisible until the late gap eventually drains it. A no-op once the generation is already reconciled, so calling it from multiple sites costs nothing extra.
   */
  syncConnectionGeneration(): void {
    if (!this.client) return;
    const current = this.client.connectionGeneration;
    if (current === this.observedConnectionGeneration) return;
    this.replay.cancelStaleConnection(current);
    this.observedConnectionGeneration = current;
  }

  /** Prompt/cancel/reply only need a bound client, not a live subscription — a dormant chat can still be prompted (the daemon attaches this connection on send). */
  requireClient(): AcpSessionClientPort {
    if (!this.client) throw new NotSentError('[acp-session] not attached — no facade client yet');
    return this.client;
  }

  /** D3 routing: an unknown-id frame with no creation marker. Tagged `'needs-replay'` so a steadily-unknown id backs off exponentially instead of firing a full replay per patch (finding 6, `acp-full-replay.ts`). Also invalidates the durable revision cursor (todo #377) — harmless even when the request below is swallowed (resume already pending), since that resume's own reply recommits a fresh one. */
  routeNeedsReplay(): void {
    this.host.clearDurableCursor();
    this.replay.routeNeedsReplay(() => this.fullReplay.requestResync('needs-replay'));
  }

  /** The FIFO-front window's own stage — where a routed frame applies (todo #385). `null` while the FIFO is empty or its front window was refused. */
  currentReplayStage(): ReplayStage | null {
    return this.replay.currentStage();
  }

  /** Tracks a frame's creation against the currently-open window, for the `itemCount` cross-check at publish (advisory only). */
  recordApplyOutcome(outcome: ApplyOutcome): void {
    this.replay.recordApplyOutcome(outcome);
  }

  dispose(): void {
    this.capabilities.dispose();
    this.cancelAllReplays();
    this.detachListeners();
    this.subscribed = false;
    this.confirmedConnectionGeneration = null;
    this.client = null;
    this.generation += 1;
  }

  private stagedReplaySupported(): boolean {
    return this.client?.mainframeCapabilities?.replayComplete === true;
  }

  private subscribeIfNeeded(): void {
    if (this.subscribed) return;
    this.wireListeners(this.requireClient());
    this.subscribed = true;
    this.generation += 1;
  }

  /** A detach, dispose, client rebind, or a gap: nothing can close any still-open window again on this binding. */
  private cancelAllReplays(): void {
    this.host.invalidateHistory?.();
    this.fullReplay.cancel();
    this.rejection.cancel();
    this.replay.cancelAll();
  }

  /** Baseline for the live-gap-vs-reconnect check in `resumeFromGap()` is refreshed here too — every (re)wire starts observing the client's CURRENT connection generation. */
  private wireListeners(client: AcpSessionClientPort): void {
    this.observedConnectionGeneration = client.connectionGeneration;
    this.unsubscribe.push(
      ...wireAcpSessionListeners(client, {
        getChatId: () => this.host.getChatId(),
        host: this.host,
        fullReplay: this.fullReplay,
        replay: this.replay,
        syncConnectionGeneration: () => this.syncConnectionGeneration(),
        isResumeOrReplayPending: () => this.resumePendingCount > 0 || this.replay.hasOpenWindow(),
        recoverReplay: () => this.rejection.reject(),
      }),
      client.onGap(() => void this.resumeFromGap()),
    );
  }

  private detachListeners(): void {
    this.unsubscribe.forEach((fn) => fn());
    this.unsubscribe.length = 0;
  }

  private async resume(
    cursor: ReplayCursor,
    opts: { bypassGuard?: boolean; suppressBackoffReset?: boolean; historyRetry?: true | string } = {},
  ): Promise<void> {
    const client = this.requireClient();
    this.host.invalidateHistory?.();
    const requestGeneration = this.generation;
    const requestConnectionGeneration = client.connectionGeneration;
    if (this.resumePendingCount === 0) this.host.onResumeStarted?.();
    this.confirmedConnectionGeneration = null;
    this.resumePendingCount += 1;
    try {
      const window = client.mainframeCapabilities?.windowedHistory ? this.host.historyWindow?.(cursor) : undefined;
      const response =
        opts.historyRetry !== undefined
          ? await client.resume(this.host.getChatId(), '', cursor, window, opts.historyRetry)
          : window
            ? await client.resume(this.host.getChatId(), '', cursor, window)
            : await client.resume(this.host.getChatId(), '', cursor);
      if (requestGeneration !== this.generation) {
        throw new ReplayCancelledError(
          `[acp-session] ${this.host.getChatId()} moved on before the resume reply arrived`,
        );
      }
      const meta = ResumeMetaSchema.safeParse(response._meta?.[MAINFRAME_META_NAMESPACE]);
      const itemCount = meta.success ? (meta.data.itemCount ?? null) : null;
      const replyCursor: RevisionCursor | null = meta.success ? (meta.data.cursor ?? null) : null;
      const isFullReplay = cursor.type === 'start' || (meta.success && meta.data.fullReplay === true);
      await this.replay.continueResume(
        this.stagedReplaySupported(),
        isFullReplay,
        itemCount,
        replyCursor,
        { generation: requestGeneration, connectionGeneration: requestConnectionGeneration },
        opts,
      );
      // Only a window that PROVABLY completed resets the backoff — not a
      // mere reply (a daemon-aborted delivery must not look like success,
      // finding 3), and not a needs-replay-triggered run (closing fine
      // isn't proof the id it was chasing is now known, finding 6).
      this.host.setHistory?.(meta.success ? meta.data.history : undefined);
      if (requestGeneration === this.generation && requestConnectionGeneration === client.connectionGeneration) {
        this.confirmedConnectionGeneration = requestConnectionGeneration;
      }
      this.rejection.replayPublished();
      if (!opts.suppressBackoffReset) this.fullReplay.reset();
    } finally {
      this.resumePendingCount -= 1;
      if (this.hasLiveSubscription) this.host.onSubscriptionConfirmed?.();
    }
  }
}

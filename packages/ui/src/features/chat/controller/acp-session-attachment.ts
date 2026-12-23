import { NotSentError } from '@qlan-ro/mainframe-client-core';
import type { ReplayCursor } from '../../../lib/daemon/acp-client';
import { AcpSessionCapabilities } from '@qlan-ro/mainframe-client-core/controller/acp-session-capabilities';
import { FullReplayRetry, type FullReplayTrigger } from './acp-full-replay';
import { ReplayCancelledError } from '@qlan-ro/mainframe-client-core/controller/acp-replay-window';
import { ReplayWindowCoordinator, type ReplayFlush } from './acp-replay-coordinator';
import { SnapshotRejectionRecovery } from '@qlan-ro/mainframe-client-core/controller/acp-snapshot-rejection';
import { applyAttachedUpdate, wireAcpSessionListeners } from './acp-session-listeners';
import { resumeStateOnly, sendResume } from './acp-session-resume';
import type { ApplyOutcome } from '@qlan-ro/mainframe-client-core/transcript/view-model/acp-item-accumulator';
import type { ResumeOptions } from '@qlan-ro/mainframe-client-core/controller/acp-resume-request';
import type {
  AcpSessionAttachmentHost,
  AcpSessionClientPort,
} from '@qlan-ro/mainframe-client-core/controller/acp-session-attachment-types';

export type {
  AcpSessionAttachmentHost,
  AcpSessionClientPort,
} from '@qlan-ro/mainframe-client-core/controller/acp-session-attachment-types';

/** How many times `ensureActive` re-checks after a superseded or failed catch-up before giving up. */
const ACTIVATION_ATTEMPTS = 3;

export class AcpSessionAttachment {
  private client: AcpSessionClientPort | null = null;
  private readonly capabilities = new AcpSessionCapabilities({
    dispatch: (event) => this.host.dispatch(event),
    isDisposed: () => this.host.isDisposed(),
  });
  private readonly unsubscribe: Array<() => void> = [];
  private subscribed = false;
  private confirmedConnectionGeneration: number | null = null;
  private generation = 0;
  private observedConnectionGeneration = 0;
  private readonly pendingResumes = new Set<symbol>();
  private latestResume: Promise<void> | null = null;
  private readonly replay = new ReplayWindowCoordinator({
    getChatId: () => this.host.getChatId(),
    sendRevision: () => this.host.sendRevision?.(),
    dispatch: (event) => this.host.dispatch(event),
    hasAccumulatedItems: () => this.host.hasAccumulatedItems(),
    beginReplay: (opts) => this.host.beginReplay(opts),
    completeReplay: (opts) => this.host.completeReplay(opts),
    discardReplay: (opts) => this.host.discardReplay(opts),
    applyUpdate: (update) => applyAttachedUpdate(this.host, update),
    applyTurnRow: (info) => this.host.onTurnRow(info),
    isResumePending: () => this.pendingResumes.size > 0,
    replayMissed: () => this.recoverMissedReplay(),
  });
  private readonly fullReplay = new FullReplayRetry(
    (opts) => this.reattach(opts),
    () => this.host.getChatId(),
    { hasOpenWindow: () => this.replay.hasOpenWindow(), abortOpenWindow: () => this.replay.abortOpenWindow() },
  );

  private readonly rejection = new SnapshotRejectionRecovery({
    getChatId: () => this.host.getChatId(),
    abortOpenReplay: () => this.replay.abortOpenWindow(),
    resume: () => void this.resumeFromGap(),
  });

  constructor(private readonly host: AcpSessionAttachmentHost) {}

  get currentClient(): AcpSessionClientPort | null {
    return this.client;
  }

  /** The session is active on the current connection and nothing is still replaying into it. */
  get hasLiveSubscription(): boolean {
    return (
      this.subscribed &&
      this.pendingResumes.size === 0 &&
      this.client !== null &&
      this.client.connected !== false &&
      this.confirmedConnectionGeneration === this.client.connectionGeneration
    );
  }

  get canPageHistory(): boolean {
    return this.subscribed && this.pendingResumes.size === 0 && !this.replay.hasOpenWindow();
  }

  bindClient(client: AcpSessionClientPort): void {
    if (this.client === client) return this.capabilities.bind(client);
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

  async attach(client: AcpSessionClientPort): Promise<void> {
    this.bindClient(client);
    this.subscribeIfNeeded();
    await this.resume({ type: 'start' });
  }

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

  /** A tab switch: this connection stops streaming the session, whose work keeps running. Never `session/close`. */
  detach(): void {
    if (!this.subscribed) return;
    this.cancelAllReplays();
    this.client?.detach(this.host.getChatId());
    this.detachListeners();
    this.subscribed = false;
    this.confirmedConnectionGeneration = null;
    this.generation += 1;
  }

  async reattach(opts: { wipe?: boolean; trigger?: FullReplayTrigger; segmentId?: string } = {}): Promise<void> {
    if (!this.subscribed) return;
    await this.resume(
      { type: 'start' },
      {
        bypassGuard: opts.wipe ?? true,
        suppressBackoffReset: opts.trigger === 'needs-replay',
        historyRetry: opts.segmentId,
      },
    );
  }

  async resumeFromGap(): Promise<void> {
    if (!this.subscribed || this.host.isDisposed()) return;
    const observedBefore = this.observedConnectionGeneration;
    this.syncConnectionGeneration();
    // An unchanged generation is a gap on the live socket: its open windows are superseded.
    if (this.requireClient().connectionGeneration === observedBefore) this.replay.abortOpenWindows('gap');
    const cursor = this.host.nextReplayFrom(this.requireClient().mainframeCapabilities ?? null);
    try {
      await this.resume(cursor);
    } catch {
      console.warn('[acp-session] resume-on-gap failed', this.host.getChatId());
      if (this.replay.isAbsorbingExpired) this.recoverMissedReplay();
    }
  }

  /** Frames were dropped with a request that timed out, so only a full replay shows them. */
  private recoverMissedReplay(): void {
    if (!this.subscribed || this.host.isDisposed()) return;
    this.fullReplay.reset();
    this.fullReplay.requestResync();
  }

  /**
   * Resolves once the daemon counts this session active on the current
   * connection, which a prompt needs (`-32002` otherwise). A subscribed
   * session waits for its catch-up, or starts one after a reconnect its gap
   * has not reached yet; an unsubscribed one resumes state only.
   */
  async ensureActive(): Promise<void> {
    const client = this.requireClient();
    for (let attempt = 0; attempt < ACTIVATION_ATTEMPTS; attempt++) {
      this.syncConnectionGeneration();
      if (this.hasLiveSubscription) return;
      if (!this.subscribed) return resumeStateOnly(client, this.host);
      const pending = this.latestResume;
      try {
        await (this.pendingResumes.size > 0 && pending ? pending : this.resumeFromGap());
      } catch (error) {
        if (!(error instanceof ReplayCancelledError)) throw error;
      }
    }
    if (!this.hasLiveSubscription) throw new NotSentError('[acp-session] the session is not active on this connection');
  }

  syncConnectionGeneration(): void {
    if (!this.client) return;
    const current = this.client.connectionGeneration;
    if (current === this.observedConnectionGeneration) return;
    this.pendingResumes.clear();
    this.confirmedConnectionGeneration = null;
    this.replay.cancelStaleConnection(current);
    this.observedConnectionGeneration = current;
  }

  requireClient(): AcpSessionClientPort {
    if (!this.client) throw new NotSentError('[acp-session] not attached — no facade client yet');
    return this.client;
  }

  routeNeedsReplay(): void {
    this.host.clearDurableCursor();
    this.replay.routeNeedsReplay(() => this.fullReplay.requestResync('needs-replay'));
  }

  currentReplay(): ReplayFlush {
    return this.replay.currentFlush();
  }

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

  private subscribeIfNeeded(): void {
    if (this.subscribed) return;
    this.wireListeners(this.requireClient());
    this.subscribed = true;
    this.generation += 1;
  }

  private cancelAllReplays(): void {
    this.host.invalidateHistory?.();
    this.fullReplay.cancel();
    this.rejection.cancel();
    this.pendingResumes.clear();
    this.replay.cancelAll();
  }

  private wireListeners(client: AcpSessionClientPort): void {
    this.observedConnectionGeneration = client.connectionGeneration;
    this.unsubscribe.push(
      ...wireAcpSessionListeners(client, {
        getChatId: () => this.host.getChatId(),
        host: this.host,
        fullReplay: this.fullReplay,
        replay: this.replay,
        syncConnectionGeneration: () => this.syncConnectionGeneration(),
        isResumeOrReplayPending: () => this.pendingResumes.size > 0 || this.replay.hasOpenWindow(),
        recoverReplay: () => this.rejection.reject(),
      }),
      client.onGap(() => void this.resumeFromGap()),
    );
  }

  private detachListeners(): void {
    this.unsubscribe.forEach((fn) => fn());
    this.unsubscribe.length = 0;
  }

  private resume(cursor: ReplayCursor, opts: ResumeOptions = {}): Promise<void> {
    const run = this.runResume(cursor, opts);
    this.latestResume = run;
    return run;
  }

  private async runResume(cursor: ReplayCursor, opts: ResumeOptions): Promise<void> {
    const client = this.requireClient();
    this.syncConnectionGeneration();
    this.host.invalidateHistory?.();
    const generation = this.generation;
    const token = Symbol();
    const assertCurrent = (connectionGeneration: number) => {
      if (!this.pendingResumes.has(token) || client.connectionGeneration !== connectionGeneration) {
        throw new ReplayCancelledError('[acp-session] attachment changed during resume');
      }
    };
    if (this.pendingResumes.size === 0) this.host.onResumeStarted?.();
    this.confirmedConnectionGeneration = null;
    this.pendingResumes.add(token);
    try {
      const cwd = await this.host.resolveSessionCwd();
      const connectionGeneration = client.connectionGeneration;
      assertCurrent(connectionGeneration);
      const historyWindow = client.mainframeCapabilities?.windowedHistory
        ? this.host.historyWindow?.(cursor)
        : undefined;
      const window = this.replay.open(cursor, { generation, connectionGeneration });
      const reply = sendResume(client, this.replay, window, { cwd, cursor, historyWindow, opts }, this.host);
      await window.promise;
      assertCurrent(connectionGeneration);
      this.host.setHistory?.((await reply)?.history);
      this.confirmedConnectionGeneration = connectionGeneration;
      this.rejection.replayPublished();
      if (!opts.suppressBackoffReset) this.fullReplay.reset();
    } finally {
      if (this.pendingResumes.delete(token) && this.hasLiveSubscription) this.host.onSubscriptionConfirmed?.();
    }
  }
}

import { NotSentError } from '@qlan-ro/mainframe-client-core';
import type { ReplayCursor } from '../../../lib/daemon/acp-client';
import { AcpSessionCapabilities } from '@qlan-ro/mainframe-client-core/controller/acp-session-capabilities';
import { FullReplayRetry, type FullReplayTrigger } from './acp-full-replay';
import { ReplayCancelledError } from '@qlan-ro/mainframe-client-core/controller/acp-replay-window';
import { ReplayWindowCoordinator } from './acp-replay-coordinator';
import { SnapshotRejectionRecovery } from '@qlan-ro/mainframe-client-core/controller/acp-snapshot-rejection';
import { wireAcpSessionListeners } from './acp-session-listeners';
import type { ApplyOutcome } from '@qlan-ro/mainframe-client-core/transcript/view-model/acp-item-accumulator';
import type { ReplayStage } from '@qlan-ro/mainframe-client-core/controller/acp-replay-stage';
import type {
  AcpSessionAttachmentHost,
  AcpSessionClientPort,
} from '@qlan-ro/mainframe-client-core/controller/acp-session-attachment-types';

export type {
  AcpSessionAttachmentHost,
  AcpSessionClientPort,
} from '@qlan-ro/mainframe-client-core/controller/acp-session-attachment-types';

import { requestResume, type ResumeOptions } from '@qlan-ro/mainframe-client-core/controller/acp-resume-request';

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
  private readonly replay = new ReplayWindowCoordinator({
    getChatId: () => this.host.getChatId(),
    dispatch: (event) => this.host.dispatch(event),
    hasAccumulatedItems: () => this.host.hasAccumulatedItems(),
    resetAccumulator: () => this.host.resetAccumulator(),
    beginReplay: (opts) => this.host.beginReplay(opts),
    completeReplay: (opts) => this.host.completeReplay(opts),
    discardReplay: (opts) => this.host.discardReplay(opts),
    isResumePending: () => this.pendingResumes.size > 0,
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

  currentReplayStage(): ReplayStage | null {
    return this.replay.currentStage();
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

  private stagedReplaySupported(): boolean {
    return this.client?.mainframeCapabilities?.replayComplete === true;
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

  private async resume(cursor: ReplayCursor, opts: ResumeOptions = {}): Promise<void> {
    const client = this.requireClient();
    this.syncConnectionGeneration();
    this.host.invalidateHistory?.();
    const generation = this.generation;
    const connectionGeneration = client.connectionGeneration;
    const token = Symbol();
    const assertCurrent = () => {
      if (!this.pendingResumes.has(token) || client.connectionGeneration !== connectionGeneration) {
        throw new ReplayCancelledError('[acp-session] attachment changed during resume');
      }
    };
    if (this.pendingResumes.size === 0) this.host.onResumeStarted?.();
    this.confirmedConnectionGeneration = null;
    this.pendingResumes.add(token);
    try {
      const window = client.mainframeCapabilities?.windowedHistory ? this.host.historyWindow?.(cursor) : undefined;
      const reply = await requestResume(client, this.host.getChatId(), cursor, opts, window);
      assertCurrent();
      await this.replay.continueResume(
        this.stagedReplaySupported(),
        reply.full,
        reply.itemCount,
        reply.cursor,
        { generation, connectionGeneration },
        opts,
      );
      assertCurrent();
      this.host.setHistory?.(reply.history);
      this.confirmedConnectionGeneration = connectionGeneration;
      this.rejection.replayPublished();
      if (!opts.suppressBackoffReset) this.fullReplay.reset();
    } finally {
      if (this.pendingResumes.delete(token) && this.hasLiveSubscription) this.host.onSubscriptionConfirmed?.();
    }
  }
}

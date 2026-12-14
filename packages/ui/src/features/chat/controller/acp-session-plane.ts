import { noteScrollTrace } from '../thread/scroll-trace-events';
import { AcpHistory } from './acp-history';
import { isHeldHistoryItem } from '@qlan-ro/mainframe-client-core/controller/acp-history-items';
import { planeWindowHost } from './acp-plane-window-host';
import type { HistoryPageResult } from '@qlan-ro/mainframe-types';
import { promptRequest, type WithTurnRows } from '@qlan-ro/mainframe-client-core';
import type { TurnRowInfo } from '@qlan-ro/mainframe-client-core';
import type { ControlResponse, PromptSendMeta, SessionUpdate } from '@qlan-ro/mainframe-types';
import { MAINFRAME_META_NAMESPACE, UsageMetaSchema } from '@qlan-ro/mainframe-types';
import {
  PromptSubmissions,
  type PromptSubmission,
} from '@qlan-ro/mainframe-client-core/controller/acp-prompt-submissions';
import { InsertedSends } from '@qlan-ro/mainframe-client-core/controller/inserted-sends';
import { TranscriptConverter } from '../view-model/convert-acp-item';
import type { AccumulatedItem } from '@qlan-ro/mainframe-client-core/transcript/view-model/acp-item-accumulator';
import { entityKey, isTranscriptUpdate } from '@qlan-ro/mainframe-client-core/transcript/view-model/entity-key';
import type { ChatStateEvent } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { AcpSessionAttachment, type AcpSessionClientPort } from './acp-session-attachment';
import { AcpTranscriptStore } from '@qlan-ro/mainframe-client-core/controller/acp-transcript-store';
import { isPlanUpdate, plansUpdated } from '@qlan-ro/mainframe-client-core/controller/acp-plans';
import type { ReplayStage } from '@qlan-ro/mainframe-client-core/controller/acp-replay-stage';
import { AcpGateTracker } from './acp-session-gates';
import { AcpRunState, type RunSnapshot } from '@qlan-ro/mainframe-client-core/controller/acp-run-state';
import { ResumeCursorTracker } from '@qlan-ro/mainframe-client-core/controller/acp-resume-cursor';
import { liveCompactionEvent } from '@qlan-ro/mainframe-client-core/controller/acp-compaction-events';
import { showNotice } from './acp-notice-toast';

export type { AcpSessionClientPort } from './acp-session-attachment';

export interface AcpSessionPlaneHost {
  getChatId: () => string;
  /** The session's absolute working directory on the daemon's machine. */
  resolveSessionCwd: (client: AcpSessionClientPort) => Promise<string>;
  dispatch: (event: ChatStateEvent) => void;
  isDisposed: () => boolean;
  sendRevision?: () => number;
  onSessionNotFound?: () => void;
}

export class AcpSessionPlane {
  private readonly store = new AcpTranscriptStore(() => ({
    strictCreation: this.attachment?.currentClient?.mainframeCapabilities?.itemCreationMarkers === true,
  }));
  private readonly cursorTracker = new ResumeCursorTracker();
  private readonly converter = new TranscriptConverter();
  private readonly windowConverter = new TranscriptConverter();
  private readonly submissions = new PromptSubmissions(() => this.attachment.requireClient().prompts);
  private readonly insertedSends = new InsertedSends({
    shows: (messageId) => this.store.accumulator.hasKey(entityKey('user_message', messageId)),
    reconciled: (clientId) => this.host.dispatch({ type: 'local.message.reconciled', clientId }),
  });
  readonly history: AcpHistory;
  private readonly attachment: AcpSessionAttachment;
  private readonly gates: AcpGateTracker;
  private readonly runState: AcpRunState;

  constructor(private readonly host: AcpSessionPlaneHost) {
    this.runState = new AcpRunState(host);
    this.gates = new AcpGateTracker({
      dispatch: (event) => this.host.dispatch(event),
      requireClient: () => this.attachment.requireClient(),
    });
    this.history = new AcpHistory({
      chatId: () => this.host.getChatId(),
      client: () => this.attachment.requireClient(),
      active: () => this.attachment.canPageHistory && !this.host.isDisposed(),
      changed: (history) => this.host.dispatch({ type: 'history.window', history }),
      prepend: (page) => this.prependPage(page),
      hasItem: (id, floor) => isHeldHistoryItem(this.store.accumulator.itemsInOrder, id, floor),
      ...planeWindowHost(this.store, { live: () => this.refreshMessages(), window: () => this.refreshWindow() }, () =>
        this.host.getChatId(),
      ),
    });
    this.attachment = new AcpSessionAttachment({
      getChatId: () => this.host.getChatId(),
      resolveSessionCwd: (client) => this.host.resolveSessionCwd(client),
      dispatch: (event) => this.host.dispatch(event),
      isDisposed: () => this.host.isDisposed(),
      nextReplayFrom: (capabilities) => this.cursorTracker.nextReplayFrom(capabilities),
      invalidateHistory: () => this.history.invalidate(),
      historyWindow: (cursor) => this.history.window(cursor),
      setHistory: (history) => this.history.reset(history),
      resetSettledCursor: () => this.cursorTracker.resetSettledCursor(),
      clearDurableCursor: () => {
        this.history.invalidate();
        this.cursorTracker.clearDurableCursor();
      },
      advanceCursorFromNotification: (cursor) => this.cursorTracker.advanceFromNotification(cursor),
      resetAccumulator: () => {
        this.history.invalidate();
        this.store.resetAll();
      },
      hasAccumulatedItems: () => this.store.accumulator.itemsInOrder.length > 0,
      onResumeStarted: () => {
        this.runState.reset();
        // The daemon restates a compaction still running after the reply.
        this.host.dispatch({ type: 'compact.reset' });
      },
      onNotice: showNotice,
      onSubscriptionConfirmed: () => this.runState.confirm(),
      onSessionNotFound: () => this.host.onSessionNotFound?.(),
      sendRevision: () => this.host.sendRevision?.(),
      onSessionUpdate: (update) => this.handleUpdate(update),
      onTurnRow: (info) => this.handleTurnRow(info),
      onPermissionRequest: (rpcId, request) => this.gates.handleGate(rpcId, request),
      onElicitationRequest: (rpcId, request) => this.gates.handleForm(rpcId, request),
      onRequestCancelled: (rpcId) => this.gates.handleCancelled(rpcId),
      beginReplay: (opts) => this.beginReplay(opts),
      completeReplay: (opts) => this.completeReplay(opts),
      discardReplay: (opts) => this.discardReplay(opts),
    });
  }

  async attach(client: AcpSessionClientPort): Promise<void> {
    await this.attachment.attach(client);
  }

  bindClient(client: AcpSessionClientPort): void {
    this.attachment.bindClient(client);
  }

  get isAttached(): boolean {
    return this.attachment.hasLiveSubscription;
  }

  async reactivate(client: AcpSessionClientPort, retryHistory?: boolean): Promise<void> {
    await this.attachment.reactivate(client, retryHistory);
  }

  detach(): void {
    // A jump window is not kept for a chat nobody is looking at: it opens at the tail again.
    this.history.returnToTail();
    this.attachment.detach();
  }

  async reattach(segmentId?: string): Promise<void> {
    await this.attachment.reattach({ segmentId });
  }

  /** Writes one attempt of a submission once the session is active here; rejects when it cannot be written. */
  async sendPrompt(text: string, sendMeta: PromptSendMeta, key: string): Promise<PromptSubmission> {
    await this.submissions.afterStop();
    // A prompt reaches only a session active on this connection; after a reconnect that is the catch-up resume.
    await this.attachment.ensureActive();
    const { extensions } = this.attachment.requireClient().prompts;
    return this.submissions.submit(promptRequest(this.host.getChatId(), text, sendMeta, extensions, key));
  }

  /** What the connected daemon honors in a prompt. */
  get promptExtensions() {
    return this.attachment.requireClient().prompts.extensions;
  }

  /** Whether the daemon sends queue snapshots, so a held send shows as a queue row. */
  get showsQueue(): boolean {
    return this.attachment.currentClient?.mainframeCapabilities?.queuedPrompts === true;
  }

  /** The send `clientId` was inserted as `messageId`: its bubble goes once the transcript shows the message. */
  sendInserted(messageId: string, clientId: string, steered: boolean): void {
    noteScrollTrace(this.host.getChatId(), 'send.ack', -1, Number(steered));
    this.insertedSends.inserted(messageId, clientId);
  }

  /** Stops the session on every device once it is active here: the daemon ignores a cancel for an inactive one. */
  cancel(): Promise<void> {
    return this.submissions.stop(async () => {
      await this.attachment.ensureActive();
      this.attachment.requireClient().cancel(this.host.getChatId());
    });
  }

  replyToPermission(response: ControlResponse, selectedOptionId?: string): void {
    this.gates.replyToPermission(response, selectedOptionId);
  }

  private prependPage(page: WithTurnRows<HistoryPageResult>): void {
    const rowsBefore = this.store.turnRows;
    const items = this.store.prepend(page.updates ?? [], page.turnRows);
    if (items.length) {
      // A window around a target is not above these rows: nothing there needs holding.
      if (!this.store.isAway)
        window.dispatchEvent(new CustomEvent('mainframe:history-prepend', { detail: this.host.getChatId() }));
      this.refreshMessages();
    } else if (this.store.turnRows !== rowsBefore) {
      this.host.dispatch({ type: 'turns.updated', turnRows: this.store.turnRows });
    }
  }

  get canSearchHistory(): boolean {
    return this.attachment.currentClient?.mainframeCapabilities?.historySearch === true;
  }

  dispose(): void {
    this.cancelPendingStop();
    this.attachment.dispose();
  }

  cancelPendingStop(): void {
    this.runState.cancelStop();
  }

  private handleUpdate(update: SessionUpdate): void {
    const { stage, sendRevision } = this.attachment.currentReplay();
    const compaction = stage ? null : liveCompactionEvent(this.store.accumulator, update);
    const outcome = this.store.apply(update, stage);
    this.attachment.recordApplyOutcome(outcome);
    if (outcome.kind === 'needs-replay') {
      this.attachment.routeNeedsReplay();
      return;
    }
    if (stage?.full) {
      if (update.sessionUpdate === 'state_update')
        stage.pendingState = this.runState.capture(update, true, sendRevision);
      return;
    }
    if (update.sessionUpdate === 'state_update') {
      const snapshot = this.runState.capture(update, stage !== null, sendRevision);
      this.applyStateUpdate(snapshot, this.store.accumulator.itemsInOrder);
      return;
    }
    if (update.sessionUpdate === 'usage_update') return this.applyUsage();
    if (isPlanUpdate(update)) return this.host.dispatch(plansUpdated(this.store));
    if (compaction) this.host.dispatch(compaction);
    if (isTranscriptUpdate(update)) this.refreshMessages();
  }

  private handleTurnRow(info: TurnRowInfo): void {
    const { stage } = this.attachment.currentReplay();
    this.store.applyTurnRow(info, stage);
    if (!stage?.full) this.host.dispatch({ type: 'turns.updated', turnRows: this.store.turnRows });
  }

  private beginReplay(opts: { full: boolean }): ReplayStage {
    return this.store.openStage(opts.full);
  }

  // A completed full stage publishes before reconciling the run state captured in that stage.
  private completeReplay(stage: ReplayStage): void {
    // Committed before the full-stage-only `publish` early return (todo
    // #377): a cursor stage's `completeReplay` call is otherwise a no-op
    // here, and its reply cursor must still land.
    this.cursorTracker.commitReplyCursor(stage.replyCursor);
    const items = this.store.publish(stage);
    this.host.dispatch(plansUpdated(this.store));
    if (!items) return;
    // Away from the tail the transcript shows the window; coming back shows what the replay published.
    this.refreshFrom(items);
    const state = stage.pendingState;
    stage.pendingState = null;
    if (state) this.applyStateUpdate(state, items);
  }

  private discardReplay(stage: ReplayStage): void {
    stage.pendingState = null;
    this.store.discard(stage);
  }

  /** Usage fields patch independently, so the merged snapshot is what the meter shows. */
  private applyUsage(): void {
    const usage = this.store.accumulator.latestUsage;
    if (usage?.used === undefined || usage.size === undefined) return;
    const meta = UsageMetaSchema.safeParse(usage.meta?.[MAINFRAME_META_NAMESPACE]);
    const percentage = meta.success ? meta.data.percentage : usage.size > 0 ? (usage.used / usage.size) * 100 : 0;
    this.host.dispatch({
      type: 'context.usage',
      percentage,
      totalTokens: usage.used,
      maxTokens: usage.size,
    });
  }

  private applyStateUpdate(snapshot: RunSnapshot, items: AccumulatedItem[]): void {
    if (snapshot.update.state === 'idle' && items.length > 0) {
      this.cursorTracker.recordSettledItem(items[items.length - 1]!.id);
    }
    this.runState.receive(snapshot, this.attachment.hasLiveSubscription);
  }

  private refreshMessages(): void {
    this.refreshFrom(this.store.accumulator.itemsInOrder);
  }

  private refreshWindow(): void {
    const now = () => new Date();
    const away = this.store.isAway;
    const messages = away
      ? this.windowConverter.convert(this.store.shown.itemsInOrder, (id) => this.store.firstSeenAtOf(id, now))
      : null;
    this.host.dispatch({ type: 'window.updated', messages, turnRows: away ? this.store.shownTurnRows : null });
  }

  private refreshFrom(items: AccumulatedItem[]): void {
    const now = () => new Date();
    const messages = this.converter.convert(items, (id) => this.store.firstSeenAtOf(id, now));
    this.host.dispatch({ type: 'transcript.updated', messages, turnRows: this.store.turnRows });
    this.insertedSends.settle();
  }
}

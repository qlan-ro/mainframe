import { noteScrollTrace } from '../thread/scroll-trace-events';
import { AcpHistory } from './acp-history';
import { isHeldHistoryItem } from './acp-history-items';
import { planeWindowHost } from './acp-plane-window-host';
import type { HistoryPageResult } from '@qlan-ro/mainframe-types';
import type { WithTurnRows } from '@/lib/daemon/acp-history-client';
import type { TurnRowInfo } from '@/lib/daemon/acp-turn-rows';
import type { ControlResponse, PromptSendMeta, SessionUpdate } from '@qlan-ro/mainframe-types';
import { MAINFRAME_META_NAMESPACE, UsageMetaSchema } from '@qlan-ro/mainframe-types';
import { TranscriptConverter } from '../view-model/convert-acp-item';
import type { AccumulatedItem } from '../view-model/acp-item-accumulator';
import type { ChatStateEvent } from './chat-thread-state';
import { AcpSessionAttachment, type AcpSessionClientPort } from './acp-session-attachment';
import { AcpTranscriptStore } from './acp-transcript-store';
import type { ReplayStage } from './acp-replay-stage';
import { AcpGateTracker } from './acp-session-gates';
import { RunStopSettle } from './acp-run-stop-settle';
import { ResumeCursorTracker } from './acp-resume-cursor';

export type { AcpSessionClientPort } from './acp-session-attachment';

type ReconcilableUserMessage = { content: Array<{ type: 'text'; text: string }> };

function asReconcilable(text: string): ReconcilableUserMessage {
  return { content: [{ type: 'text', text }] };
}

export interface AcpSessionPlaneHost {
  /** The daemon chat id at call time (it flips on `setRemoteId`). */
  getChatId: () => string;
  dispatch: (event: ChatStateEvent) => void;
  isDisposed: () => boolean;
}

export class AcpSessionPlane {
  /** Owns the visible + staging accumulators (D4) — `strictCreation` is read fresh per accumulator since capabilities are only known once a client attaches. */
  private readonly store = new AcpTranscriptStore(() => ({
    strictCreation: this.attachment?.currentClient?.mainframeCapabilities?.itemCreationMarkers === true,
  }));
  private readonly cursorTracker = new ResumeCursorTracker();
  /** Per-chat conversion cache: a frame re-converts only the container it touched, every other message keeps its identity. */
  private readonly converter = new TranscriptConverter();
  private readonly windowConverter = new TranscriptConverter();
  /** Item ids already fed to the reconcile matcher — see `takeUnreconciledUserMessages()`. */
  private readonly reconciledUserItemIds = new Set<string>();
  readonly history: AcpHistory;
  private readonly attachment: AcpSessionAttachment;
  private readonly gates: AcpGateTracker;
  private readonly runStop: RunStopSettle;

  private pendingRunState: {
    update: Extract<SessionUpdate, { sessionUpdate: 'state_update' }>;
    replayed: boolean;
  } | null = null;

  constructor(private readonly host: AcpSessionPlaneHost) {
    this.runStop = new RunStopSettle({ dispatch: (event) => this.host.dispatch(event) });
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
        // `reconciledUserItemIds` deliberately survives: the replay that
        // refills the accumulator carries the same stable ids, and those
        // messages were reconciled once already (R3.3).
      },
      hasAccumulatedItems: () => this.store.accumulator.itemsInOrder.length > 0,
      onResumeStarted: () => {
        this.pendingRunState = null;
      },
      onSubscriptionConfirmed: () => {
        const pending = this.pendingRunState;
        this.pendingRunState = null;
        if (pending) this.dispatchRunState(pending.update, pending.replayed);
      },
      onSessionUpdate: (update) => this.handleUpdate(update),
      onTurnRow: (info) => this.handleTurnRow(info),
      onPermissionRequest: (rpcId, request) => this.gates.handleGate(rpcId, request),
      onGateResolvedForSession: (requestId) => this.gates.handleGateResolved(requestId),
      beginReplay: (opts) => this.beginReplay(opts),
      completeReplay: (opts) => this.completeReplay(opts),
      discardReplay: (opts) => this.discardReplay(opts),
    });
  }

  /** Bind to the shared per-profile client and full-replay this chat. Idempotent per client. */
  async attach(client: AcpSessionClientPort): Promise<void> {
    await this.attachment.attach(client);
  }

  /** Bind (or rebind) the client without subscribing — prompt/cancel/reply work from here; no wire traffic (D2, T33). */
  bindClient(client: AcpSessionClientPort): void {
    this.attachment.bindClient(client);
  }

  /** ACP owns run state only after the current subscription has finished replaying. */
  get isAttached(): boolean {
    return this.attachment.hasLiveSubscription;
  }

  /** Re-establish the live stream after a detach — cursor resume from the last settled item, not a full replay (D2, T33). */
  async reactivate(client: AcpSessionClientPort, retryHistory?: boolean): Promise<void> {
    await this.attachment.reactivate(client, retryHistory);
  }

  /** Drop the live stream (D2 dormancy): tells the daemon, stops listening, keeps the client bound. */
  detach(): void {
    // A jump window is not kept for a chat nobody is looking at: it opens at the tail again.
    this.history.returnToTail();
    this.attachment.detach();
  }

  /** Full re-replay of the current transcript (e.g. after a server-side wipe). */
  async reattach(segmentId?: string): Promise<void> {
    await this.attachment.reattach({ segmentId });
  }

  async sendPrompt(text: string, sendMeta: PromptSendMeta): Promise<{ queued: boolean; queuedMessageId?: string }> {
    const client = this.attachment.requireClient();
    // The daemon attaches THIS connection on the prompt path with a fresh stream even if a reconnect elsewhere beat this attachment's own gap (re-review LOW) — reconcile first, or the live turn this send starts routes into a stale window's staging and stays invisible until the late gap catches up.
    this.attachment.syncConnectionGeneration();
    const meta = Object.keys(sendMeta).length > 0 ? { _meta: { [MAINFRAME_META_NAMESPACE]: sendMeta } } : {};
    const chatId = this.host.getChatId();
    const response = await client.prompt(chatId, text, meta);
    const queuedState = response._meta?.[MAINFRAME_META_NAMESPACE] as
      { position?: number; messageId?: string } | undefined;
    if (typeof queuedState?.position === 'number' || sendMeta.steer === true) {
      noteScrollTrace(chatId, 'send.ack', queuedState?.position ?? -1, Number(sendMeta.steer === true));
    }
    return {
      queued: queuedState?.position != null,
      ...(typeof queuedState?.messageId === 'string' && { queuedMessageId: queuedState.messageId }),
    };
  }

  cancel(): void {
    this.attachment.requireClient().cancel(this.host.getChatId());
  }

  /** Answer a gate — see `AcpGateTracker.replyToPermission` (spec decision 12). */
  replyToPermission(response: ControlResponse, selectedOptionId?: string): void {
    this.gates.replyToPermission(response, selectedOptionId);
  }

  /**
   * Raw user-message texts straight from the accumulator — the reconcile
   * matcher's input. Raw, not converted: conversion strips sentinels
   * (captures, review comments) that the optimistic pending's sent text
   * still carries, and the multiset match must compare like with like.
   */
  userMessageContents(): ReconcilableUserMessage[] {
    return this.userItems().map(({ text }) => asReconcilable(text));
  }

  // Stable IDs prevent historical duplicates from reconciling a new optimistic send.
  takeUnreconciledUserMessages(): ReconcilableUserMessage[] {
    const fresh: ReconcilableUserMessage[] = [];
    for (const { id, text } of this.userItems()) {
      if (this.reconciledUserItemIds.has(id)) continue;
      this.reconciledUserItemIds.add(id);
      fresh.push(asReconcilable(text));
    }
    return fresh;
  }

  private prependPage(page: WithTurnRows<HistoryPageResult>): void {
    const rowsBefore = this.store.turnRows;
    const items = this.store.prepend(page.updates ?? [], page.turnRows);
    for (const item of items) {
      if (item.kind === 'message' && item.role === 'user') this.reconciledUserItemIds.add(item.id);
    }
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

  private userItems(): Array<{ id: string; text: string }> {
    return this.store.accumulator.itemsInOrder.flatMap((item) => {
      if (item.kind !== 'message' || item.role !== 'user') return [];
      const text = item.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('');
      return [{ id: item.id, text }];
    });
  }

  dispose(): void {
    this.cancelPendingStop();
    this.attachment.dispose();
  }

  /** Cancels the deferred `run.stopped` an idle `state_update` scheduled (D7, finding 10) — see `acp-run-stop-settle.ts`. Called before forwarding ANY `run.started`, from any source. */
  cancelPendingStop(): void {
    this.runStop.cancel();
  }

  /**
   * Applies a frame to whichever window owns it right now — the FIFO-front
   * window's own stage, or `visible` when none is open (D4; per-window
   * ownership, todo #385). A `needs-replay` outcome (D3 strict mode) leaves
   * state untouched and routes to a bounded resync instead. While a FULL
   * stage is staging, state frames are captured on THAT stage for its own
   * `completeReplay()` to replay once, against the items it actually
   * published — never dispatched live, so a mid-replay snapshot can't flap
   * the run indicator or settle the cursor against the wrong (stale,
   * still-visible) transcript.
   */
  private handleUpdate(update: SessionUpdate): void {
    const stage = this.attachment.currentReplayStage();
    const outcome = this.store.apply(update, stage);
    this.attachment.recordApplyOutcome(outcome);
    if (outcome.kind === 'needs-replay') {
      this.attachment.routeNeedsReplay();
      return;
    }
    if (stage?.full) {
      if (update.sessionUpdate === 'state_update') stage.pendingState = update;
      return;
    }
    if (update.sessionUpdate === 'state_update') {
      this.applyStateUpdate(update, this.store.accumulator.itemsInOrder, stage !== null);
      return;
    }
    if (update.sessionUpdate === 'usage_update') {
      this.applyUsageUpdate(update);
      return;
    }
    this.refreshMessages();
  }

  /**
   * A turn row's info goes where its items go (todo #467): a full stage keeps
   * it with its staged items until `replay_complete` publishes both; otherwise
   * it changes the live book at once.
   */
  private handleTurnRow(info: TurnRowInfo): void {
    const stage = this.attachment.currentReplayStage();
    this.store.applyTurnRow(info, stage);
    if (!stage?.full) this.host.dispatch({ type: 'turns.updated', turnRows: this.store.turnRows });
  }

  /** `AcpSessionAttachmentHost.beginReplay` — a replay window opened (D4); returns that window's own stage. */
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
    if (!items) return;
    // Away from the tail the transcript shows the window; coming back shows what the replay published.
    this.refreshFrom(items);
    const state = stage.pendingState;
    stage.pendingState = null;
    if (state) this.applyStateUpdate(state, items, true);
  }

  /** `AcpSessionAttachmentHost.discardReplay` — THIS window's stage was discarded: a daemon `aborted:true`, or a previously client-aborted window's marker finally arriving. The visible transcript is untouched. */
  private discardReplay(stage: ReplayStage): void {
    stage.pendingState = null;
    this.store.discard(stage);
  }

  /**
   * `usage_update` → the context meter. The CLI's own percentage rides
   * `_meta["_mainframe.dev"]` (it accounts for the usable-window buffer, so
   * used/size is only the fallback when the meta is absent).
   */
  private applyUsageUpdate(update: Extract<SessionUpdate, { sessionUpdate: 'usage_update' }>): void {
    const meta = UsageMetaSchema.safeParse(update._meta?.[MAINFRAME_META_NAMESPACE]);
    const percentage = meta.success ? meta.data.percentage : update.size > 0 ? (update.used / update.size) * 100 : 0;
    this.host.dispatch({
      type: 'context.usage',
      percentage,
      totalTokens: update.used,
      maxTokens: update.size,
    });
  }

  /** `items` is explicit — the live accumulator's for a live frame, or the just-published items for a full stage's own `completeReplay()` — never the stale, pre-publish visible transcript. */
  private applyStateUpdate(
    update: Extract<SessionUpdate, { sessionUpdate: 'state_update' }>,
    items: AccumulatedItem[],
    replayed: boolean,
  ): void {
    if (update.state === 'idle' && items.length > 0) {
      this.cursorTracker.recordSettledItem(items[items.length - 1]!.id);
    }
    if (!this.attachment.hasLiveSubscription) {
      this.pendingRunState = { update, replayed };
      return;
    }
    this.dispatchRunState(update, replayed);
  }

  private dispatchRunState(update: Extract<SessionUpdate, { sessionUpdate: 'state_update' }>, replayed: boolean): void {
    if (update.state === 'running') {
      this.runStop.cancel();
      const startedAtMs = update._meta?.['_mainframe.dev']?.startedAtMs;
      const start = { ...(startedAtMs !== undefined && { startedAtMs }), ...(replayed && { replayed }) };
      this.host.dispatch({ type: 'run.started', ...start });
      return;
    }
    if (update.state === 'idle') this.runStop.scheduleStop();
  }

  private refreshMessages(): void {
    this.refreshFrom(this.store.accumulator.itemsInOrder);
  }

  /** The window around a jump target, converted apart from the live window so neither loses its identities; null once it is gone. */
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
  }
}

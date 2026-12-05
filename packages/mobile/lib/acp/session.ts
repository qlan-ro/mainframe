import type { ControlResponse, PromptSendMeta, SessionUpdate, QueuedMessageRef } from '@qlan-ro/mainframe-types';
import { MAINFRAME_META_NAMESPACE } from '@qlan-ro/mainframe-types';
import { lazyToolImagesActive, revisionCursorsActive, windowedHistoryActive } from './capabilities';
import { NeedsReplayCooldown } from './needs-replay-cooldown';
import { FullReplayRetry } from './full-replay';
import { SessionAttachment } from './session-attachment';
import { SessionTranscript } from './session-transcript';
import { SessionReplay } from './session-replay';
import { SessionHistory } from './session-history';
import { SessionGates } from './session-gates';
import type { ResumeDeliveryContext, ResumeOutcome } from './resume-delivery-types';
import type { ReplayCursor } from './facade-client';
import type { ChatSessionClient, ChatSessionSink } from './session-types';
export type { ChatSessionClient, ChatSessionSink } from './session-types';

export class ChatSession {
  private readonly attachment = new SessionAttachment();
  private readonly transcript: SessionTranscript;
  private readonly replay: SessionReplay;
  private readonly history: SessionHistory;
  private readonly gates: SessionGates;
  private readonly fullReplay: FullReplayRetry;
  private readonly missing: NeedsReplayCooldown;
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    readonly chatId: string,
    private readonly sink: ChatSessionSink,
  ) {
    this.transcript = new SessionTranscript(chatId, sink);
    this.gates = new SessionGates(sink);
    this.history = new SessionHistory(chatId, this.attachment, this.transcript, sink);
    this.replay = new SessionReplay(
      chatId,
      this.attachment,
      this.transcript,
      () => this.cancelRefresh(),
      (outcome, recovery, automatic) => this.settled(outcome, recovery, automatic),
    );
    this.fullReplay = new FullReplayRetry(
      () => this.recover(),
      () => chatId,
      (success) => this.missing.settled(success),
    );
    this.missing = new NeedsReplayCooldown(
      () => this.fullReplay.requestResync(),
      () => this.attachment.pendingCount > 0 || this.fullReplay.busy,
    );
  }

  get isSubscribed(): boolean {
    return this.attachment.subscribed;
  }

  async attach(client: ChatSessionClient): Promise<void> {
    const same = this.isSubscribed && this.attachment.client === client;
    if (!same) {
      this.detach();
      this.attachment.bind(client);
      this.wire(client);
    }
    this.attachment.refreshConnection();
    this.configureTranscript(client);
    this.missing.cancel();
    this.fullReplay.cancel();
    this.fullReplay.reset();
    await this.request(same && this.transcript.loaded ? this.transcript.cursor : { type: 'start' }).reply;
  }

  /** Loads one older page, or everything down to `untilItemId`; true when applied. */
  loadOlder(untilItemId?: string): Promise<boolean> {
    return this.history.load(untilItemId);
  }

  /** Whether the item is loaded content of the transcript (not just context ahead of the loaded range). */
  holdsHistoryItem(itemId: string): boolean {
    return this.transcript.hasItem(itemId);
  }

  /** Held only as context ahead of the loaded range (a task card whose earlier children are not loaded). */
  isHistoryContext(itemId: string): boolean {
    return this.transcript.isContextItem(itemId);
  }

  get canSearchHistory(): boolean {
    return this.history.canSearch;
  }

  searchHistory(query: string) {
    return this.history.search(query);
  }

  detach(): void {
    this.history.invalidate();
    this.cancelRefresh();
    this.fullReplay.cancel();
    this.missing.cancel();
    this.attachment.detach(this.chatId);
  }

  dispose(): void {
    this.detach();
    this.attachment.client = null;
  }

  async prompt(text: string, meta: PromptSendMeta): Promise<{ queued: boolean }> {
    const extra = Object.keys(meta).length > 0 ? { _meta: { [MAINFRAME_META_NAMESPACE]: meta } } : {};
    const response = await this.attachment.requireClient().prompt(this.chatId, text, extra);
    const state = response._meta?.[MAINFRAME_META_NAMESPACE] as { position?: number } | undefined;
    return { queued: state?.position != null };
  }

  cancel(): void {
    this.attachment.requireClient().cancel(this.chatId);
  }
  answerGate(response: ControlResponse, optionId: string): void {
    this.gates.answer(this.attachment.requireClient(), response, optionId);
  }

  private wire(client: ChatSessionClient): void {
    const binding = this.attachment.binding;
    const mine = (id: string) =>
      id === this.chatId &&
      this.isSubscribed &&
      this.attachment.client === client &&
      this.attachment.binding === binding;
    this.attachment.listen(
      client.onSessionUpdate((id, update, context) => {
        if (mine(id)) this.update(update, context);
      }),
      client.onQueueState((id, refs, context) => {
        if (mine(id)) this.queue(refs, context);
      }),
      client.onPermissionRequest((id, request) => {
        if (mine(request.sessionId)) this.gates.receive(client, id, request);
      }),
      client.onGateResolved((id, requestId) => {
        if (mine(id)) this.gates.resolve(client, requestId);
      }),
      client.onTranscriptCleared((id) => {
        if (mine(id)) this.clear();
      }),
      client.onCursor((id, cursor) => {
        if (mine(id) && this.attachment.pendingCount === 0 && !this.transcript.replaying) {
          this.transcript.advanceRevision(cursor);
        }
      }),
      client.onResync((id) => {
        if (mine(id)) {
          this.transcript.clearRevision();
          this.missing.cancel();
          this.fullReplay.requestResync();
        }
      }),
      client.onGap(() => {
        if (mine(this.chatId)) this.gap();
      }),
    );
  }

  /** Every resume resets the daemon's window floor, so an older page issued before it is void. */
  private request(cursor: ReplayCursor, automatic = false) {
    this.history.invalidate();
    return this.replay.request(cursor, automatic);
  }

  private configureTranscript(client: ChatSessionClient): void {
    const capabilities = client.mainframeCapabilities;
    this.transcript.configure({
      strict: capabilities?.itemCreationMarkers === true,
      revisions: revisionCursorsActive(capabilities),
      windowed: windowedHistoryActive(capabilities),
      lazyImages: lazyToolImagesActive(capabilities),
    });
  }

  private owns(context?: ResumeDeliveryContext): boolean {
    if (!context) return true;
    return (
      context.kind !== 'discard' &&
      context.delivery.owner === this.attachment.capture().owner &&
      context.delivery.connectionGeneration === this.attachment.requireClient().connectionGeneration
    );
  }

  private update(update: SessionUpdate, context?: ResumeDeliveryContext): void {
    if (!this.owns(context)) return;
    const previousRunState = this.transcript.runState;
    const wasInterrupted = this.transcript.interrupted;
    const result = this.transcript.apply(update, context);
    if (result.needsReplay) {
      this.transcript.clearRevision();
      this.missing.signal();
    }
    if (!result.live) return;
    if (update.sessionUpdate === 'state_update') {
      // A held prompt must reach the list before running can mark its latest reply live.
      if (
        update.state === 'running' &&
        previousRunState !== 'running' &&
        this.refreshTimer !== null &&
        !context &&
        this.attachment.pendingCount === 0
      ) {
        this.cancelRefresh();
        this.transcript.refresh();
      }
      if (this.transcript.runState) this.sink.setRunState(this.transcript.runState);
      const interruptionChanged = this.transcript.interrupted !== wasInterrupted;
      const hasPendingText = update.state === 'idle' && this.refreshTimer !== null;
      if (context ? interruptionChanged : interruptionChanged || hasPendingText) {
        if (context || this.attachment.pendingCount > 0) this.scheduleRefresh();
        else {
          this.cancelRefresh();
          this.transcript.refresh();
        }
      }
    } else if (result.changed) this.scheduleRefresh(update.sessionUpdate === 'user_message_chunk');
  }

  private queue(refs: QueuedMessageRef[], context?: ResumeDeliveryContext): void {
    if (this.owns(context) && this.transcript.queue(refs, context)) this.scheduleRefresh(true);
  }

  private gap(): void {
    const changed = this.attachment.refreshConnection();
    if (!changed && !this.transcript.loaded && this.attachment.pendingCount > 0 && !this.transcript.replaying) return;
    this.missing.cancel();
    this.fullReplay.cancel();
    this.fullReplay.reset();
    this.configureTranscript(this.attachment.requireClient());
    void this.request(this.transcript.loaded ? this.transcript.cursor : { type: 'start' }).reply.catch(() => {});
  }

  private recover(): Promise<void> {
    if (!this.isSubscribed || !this.attachment.currentConnection) {
      this.fullReplay.cancel();
      this.missing.cancel();
      return Promise.resolve();
    }
    const attempt = this.request({ type: 'start' }, true);
    void attempt.reply.catch(() => {});
    return attempt.completion;
  }

  private settled(outcome: ResumeOutcome, recovery: boolean, automatic: boolean): void {
    if (automatic) return;
    const snapshot = this.attachment.capture();
    queueMicrotask(() => {
      if (!this.attachment.current(snapshot)) return;
      if (recovery) {
        this.missing.cancel();
        this.fullReplay.requestResync();
      } else {
        if (outcome === 'complete') this.fullReplay.reset();
        this.missing.flush();
      }
    });
  }

  private clear(): void {
    this.history.invalidate();
    this.cancelRefresh();
    this.missing.cancel();
    this.attachment.invalidate();
    this.transcript.clear();
    this.fullReplay.requestWipe();
  }

  private scheduleRefresh(immediate = false): void {
    const replayPending = this.attachment.pendingCount > 0;
    if (immediate && !replayPending) this.cancelRefresh();
    if (this.refreshTimer !== null) return;
    const snapshot = this.attachment.capture();
    this.refreshTimer = setTimeout(
      () => {
        this.refreshTimer = null;
        if (this.attachment.current(snapshot)) this.transcript.refresh();
      },
      replayPending ? 120 : immediate ? 0 : 64,
    );
  }

  private cancelRefresh(): void {
    if (this.refreshTimer !== null) clearTimeout(this.refreshTimer);
    this.refreshTimer = null;
  }
}

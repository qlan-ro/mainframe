import { traceChatDispatch } from './trace-chat-dispatch';
import { SubagentHistoryClient } from './subagent-history-client';
import type { AppendMessage } from '@assistant-ui/react';
import type { Chat, ControlResponse, PromptRemedy, PromptSendMeta } from '@qlan-ro/mainframe-types';
import type { DaemonWsClient } from '../../../lib/daemon/ws-client';
import { getAcpFacadeClient } from '../../../lib/daemon/acp-clients';
import type { AcpSessionClientPort } from './acp-session-attachment';
import { emitUserSent } from './user-sent';
import {
  createChatThreadState,
  reduceChatThreadState,
  type ChatThreadState,
  type ChatStateEvent,
} from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { AcpSessionPlane } from './acp-session-plane';
import {
  acceptWorktreeOffer,
  dismissWorktreeOffer,
  retryChatMessage,
  sendChatMessage,
  sendHeldMessages,
  type ChatActionHost,
} from './chat-actions';
import * as queue from './remove-queued';
import { followOutbox } from './follow-outbox';
import { ChatConfigReconciler, ChatPlaneLoader } from './chat-plane-loader';
import { ChatActivation } from './chat-activation';
import { ChatStop } from './chat-stop';
import { sendKeyed } from './keyed-send';
import { ChatLiveSubscription } from './chat-live-subscription';
import { resolveChatCwd } from '../../../lib/daemon/acp-sessions';

export type AcpClientHandle = AcpSessionClientPort & { ensureConnected(): Promise<unknown> };

export class AcpChatController {
  private state: ChatThreadState;
  private readonly listeners = new Set<() => void>();
  private readonly plane: AcpSessionPlane;
  private readonly loader: ChatPlaneLoader;
  private disposed = false;
  private readonly stop: ChatStop;
  private sendRevision = 0;
  private readonly config: ChatConfigReconciler;
  private daemonId: string;
  private remoteIdSet = false;
  private readonly activation: ChatActivation;
  private readonly liveSub: ChatLiveSubscription;
  private readonly threadId: string;
  private readonly actionHost: ChatActionHost;
  private readonly stopFollowing: () => void;

  private makeActionHost(): ChatActionHost {
    return {
      getPort: () => this.port,
      getDaemonId: () => this.daemonId,
      getState: () => this.state,
      dispatch: (event) => this.dispatch(event),
      load: () => this.load(),
      sendPrompt: (text, meta, key, live) => this.plane.sendPrompt(text, meta, key, live),
      beginSend: () => this.stop.beginSend(),
      settleAnswered: (attempt, uncertain) => void this.stop.settleAnswered(attempt, uncertain),
      promptExtensions: () => this.plane.promptExtensions,
      showsQueue: () => this.plane.showsQueue,
      sendInserted: (messageId, clientId, steered) => this.plane.sendInserted(messageId, clientId, steered),
      announceUserSend: () => this.announceUserSend(),
    };
  }

  constructor(
    chatId: string,
    private readonly port: number,
    private readonly ws: DaemonWsClient,
    private readonly resolveClient: (profile: string) => AcpClientHandle = getAcpFacadeClient,
    private readonly resolveCwd: typeof resolveChatCwd = resolveChatCwd,
  ) {
    this.daemonId = chatId;
    this.threadId = chatId;
    this.state = createChatThreadState(chatId);
    this.plane = new AcpSessionPlane({
      getChat: () => this.state.chatConfig,
      getChatId: () => this.daemonId,
      resolveSessionCwd: () => this.resolveCwd(this.port, this.state.chatConfig),
      dispatch: (event) => this.dispatch(event),
      isDisposed: () => this.disposed,
      sendRevision: () => this.sendRevision,
      onSessionNotFound: () => void this.loader.relocate(),
    });
    this.actionHost = this.makeActionHost();
    this.stop = new ChatStop(
      this.actionHost,
      () => this.plane.cancel(),
      () => this.sendRevision,
    );
    this.stopFollowing = followOutbox(this.actionHost, (listener) => this.subscribeState(listener));
    this.config = new ChatConfigReconciler(this.actionHost, () => this.disposed);
    this.loader = new ChatPlaneLoader(this.loaderHost);
    this.activation = new ChatActivation(this.activationHost);
    this.liveSub = new ChatLiveSubscription({
      ...this.loaderHost,
      dispatch: (event) => {
        this.config.observe(event);
        this.dispatch(event);
      },
      getChatId: () => this.daemonId,
      getWs: () => this.ws,
      onLive: () => void this.loader.catchUp(),
      isFacadeAttached: () => this.plane.isAttached,
    });
  }

  private readonly loaderHost = {
    getPort: () => this.port,
    getDaemonId: () => this.daemonId,
    isLocalOnly: () => this.daemonId.startsWith('__LOCALID_'),
    isDisposed: () => this.disposed,
    isReady: () => this.state.loadState.type === 'ready',
    hasFailed: () => this.state.loadState.type === 'error',
    isActive: () => this.activation.isActive,
    workflowRuns: () => this.state.workflowRuns,
    dispatch: (event: ChatStateEvent) => this.dispatch(event),
    resolveClient: (profile: string) => this.resolveClient(profile),
    bindPlane: (client: AcpClientHandle) => this.plane.bindClient(client),
    unbindPlane: () => this.plane.detach(),
    reactivatePlane: (client: AcpClientHandle, retryHistory?: boolean) => this.reactivatePlane(client, retryHistory),
  };

  private readonly activationHost = {
    isLocalOnly: this.loaderHost.isLocalOnly,
    isReady: this.loaderHost.isReady,
    chatId: this.loaderHost.getDaemonId,
    getClient: () => this.loader.getClient(),
    load: () => this.load(),
    reactivatePlane: this.loaderHost.reactivatePlane,
    detachPlane: () => this.plane.detach(),
  };

  isHistoryContext = (itemId: string) => this.plane.history.isContextItem(itemId);
  get historyGeneration(): number {
    return this.plane.history.loadGeneration;
  }
  loadEarlier(untilItemId?: string): Promise<boolean> {
    return this.plane.history.load(untilItemId);
  }
  loadLater(): Promise<boolean> {
    return this.plane.history.loadLater();
  }
  returnToTail = (): void => void this.plane.history.returnToTail();
  trimToNewestPage(mayStartAt?: (messageId: string) => boolean): void {
    void this.plane.history.trim(mayStartAt);
  }
  loadEarlierLive(untilItemId?: string): Promise<boolean> {
    return this.plane.history.loadLive(untilItemId);
  }
  get liveHistory() {
    return this.plane.history.liveHistory;
  }
  get shownMessages() {
    return this.state.windowMessages ?? this.state.messages;
  }
  private async reactivatePlane(client: AcpClientHandle, retryHistory?: boolean): Promise<void> {
    await this.liveSub.whenTranscriptReady();
    if (this.disposed || !this.activation.isActive || this.loader.getClient() !== client) return;
    await this.plane.reactivate(client, retryHistory);
  }
  readonly subagentHistory = new SubagentHistoryClient(
    () => this.load().then(() => this.loader.getClient()),
    () => this.daemonId,
  );
  searchHistory = (query: string) => this.plane.history.search(query);
  copyHistory = (untilItemId: string, count: number) => this.plane.history.copyBefore(untilItemId, count);
  get canSearchHistory(): boolean {
    return this.plane.canSearchHistory;
  }

  public getState(): ChatThreadState {
    return this.state;
  }
  public getThreadId(): string {
    return this.threadId;
  }
  public getDaemonId(): string {
    return this.daemonId;
  }
  public hasRemoteId(): boolean {
    return this.remoteIdSet || !this.loaderHost.isLocalOnly();
  }
  public subscribeState(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }
  // StrictMode can overlap observers, while the facade plane is gated by setActive.
  public subscribeLive(warmTranscript = true): () => void {
    return this.liveSub.subscribe(warmTranscript);
  }
  public setActive(active: boolean): void {
    this.activation.setActive(active);
  }
  public isInUse(): boolean {
    return this.activation.isActive || this.liveSub.isSubscribed;
  }
  public holdActive(): () => void {
    return this.activation.hold();
  }
  public setRemoteId(remoteId: string): void {
    if (this.remoteIdSet) {
      if (this.daemonId === remoteId) return;
      throw new Error(`[acp-chat] setRemoteId called twice (${this.daemonId} → ${remoteId})`);
    }
    this.remoteIdSet = true;
    this.daemonId = remoteId;
    this.dispatch({ type: 'chat.id.adopted', chatId: remoteId });
    void this.load().catch((err: unknown) => console.warn('[acp-chat] post-adopt load failed', err));
    this.activation.onRemoteIdAdopted();
  }
  public dispose(): void {
    this.disposed = true;
    this.stopFollowing();
    this.liveSub.dispose();
    this.plane.dispose();
    this.listeners.clear();
  }
  public load(force = false): Promise<void> {
    return this.loader.load(force);
  }
  refresh = (): Promise<void> => this.load(true);
  public retrySegmentHistory(segmentId: string): Promise<void> {
    return this.plane.reattach(segmentId).catch((error: unknown) => this.dispatch({ type: 'history.failed', error }));
  }
  public sendMessage(message: AppendMessage, options?: Parameters<typeof sendChatMessage>[2]): Promise<void> {
    return sendChatMessage(this.actionHost, message, options);
  }
  sendKeyed = (text: string, key: string, meta?: PromptSendMeta) => sendKeyed(this.actionHost, text, key, meta);
  private announceUserSend(): void {
    this.plane.history.returnToTail();
    emitUserSent([this.threadId, this.daemonId]);
  }
  public async retryMessage(clientId: string, remedy?: PromptRemedy): Promise<void> {
    await retryChatMessage(this.actionHost, clientId, { remedy });
  }
  withholdSends = () => this.stop.withhold();
  public cancel(): Promise<void> {
    return this.stop.cancel();
  }
  public async replyToPermission(response: ControlResponse, selectedOptionId?: string): Promise<void> {
    if (!this.getState().interactions.permissions[response.requestId]) return;
    this.plane.replyToPermission(response, selectedOptionId);
  }
  public sendHeld(messageId: string, shown?: Parameters<typeof sendHeldMessages>[2]): Promise<'changed' | void> {
    return sendHeldMessages(this.actionHost, messageId, shown);
  }
  resumeQueue = () => queue.resumeQueue(this.actionHost);
  sendQueueNow = (messageId: string) => queue.sendQueueNow(this.actionHost, messageId);
  public cancelQueued(messageId: string): Promise<boolean> {
    return queue.removeQueuedMessage(this.actionHost, messageId);
  }
  takeQueued = (messageId: string) => queue.takeQueuedMessage(this.actionHost, messageId);
  holdParked = (place?: Parameters<typeof queue.holdParked>[1]) => queue.holdParked(this.actionHost, place);
  askBack = (ref: Parameters<typeof queue.askBack>[1]) => queue.askBack(this.actionHost, ref);
  public editQueued(messageId: string, content: string): Promise<void> {
    return queue.editQueued(this.actionHost, messageId, content);
  }
  public acceptWorktreeOffer(worktreePath: string): Promise<void> {
    return acceptWorktreeOffer(this.actionHost, worktreePath);
  }
  public dismissWorktreeOffer(worktreePath: string): Promise<void> {
    return dismissWorktreeOffer(this.actionHost, worktreePath);
  }
  public clearWorktreeSwitch(): void {
    this.dispatch({ type: 'worktree.switch.cleared' });
  }
  public reconcileModelResponse(
    chatId: string,
    request: () => Promise<Chat | undefined>,
    onAccepted?: () => void,
  ): Promise<void> {
    return this.config.reconcile(chatId, request, onAccepted);
  }
  /** A `chat.updated` heard outside this chat's side-band: a move to another adapter applies even unsubscribed. */
  public observeChat(chat: Chat): void {
    if (chat.id !== this.daemonId || chat.adapterId === (this.state.chatConfig?.adapterId ?? chat.adapterId)) return;
    this.config.observe({ type: 'chat.config.updated', chat });
    this.dispatch({ type: 'chat.config.updated', chat });
  }
  private dispatch(event: ChatStateEvent): void {
    if (event.type === 'chat.config.updated') void this.loader.follow(event.chat.adapterId);
    const send = event.type === 'run.started' && event.optimistic === true;
    // A send lands an armed stop first, so a send answered without a turn still settles.
    if (event.type === 'run.started' || event.type === 'run.failed') this.plane.endPendingStop(send);
    if (send) this.sendRevision += 1;
    if (event.type === 'run.stopped' || event.type === 'compact.done' || event.type === 'transcript.cleared') {
      this.plane.history.resnapshot();
    }
    const nextState = reduceChatThreadState(this.state, event);
    traceChatDispatch(this.daemonId, event, this.state, nextState);
    if (nextState === this.state) return;
    this.state = nextState;
    for (const listener of this.listeners) listener();
  }
}

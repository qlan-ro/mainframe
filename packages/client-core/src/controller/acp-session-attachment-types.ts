import type {
  CreateElicitationResponse,
  FormElicitationRequest,
  HistoryPageParams,
  HistoryPageResult,
  HistorySearchResult,
  HistoryState,
  HistoryWindow,
  ReplayCursor,
  JsonRpcRequestId,
  MainframeCapabilities,
  RequestPermissionRequest,
  RequestPermissionResponse,
  ResumeSessionResponse,
  RevisionCursor,
  SessionCapabilitiesMeta,
  SessionUpdate,
} from '@qlan-ro/mainframe-types';
import type {
  CursorListener,
  QueueStateListener,
  ResyncListener,
  RetryStatusListener,
  SessionUpdateListener,
  TranscriptClearedListener,
  SnapshotRejectedListener,
  SnapshotStartListener,
  TurnRowListener,
} from '../acp-notification-router';
import type {
  ElicitationRequestListener,
  PermissionRequestListener,
  RequestCancelledListener,
} from '../acp-inbound-requests';
import type { TurnRowInfo } from '../acp-turn-rows';
import type { CapabilitiesListener } from '../acp-capability-state';
import type { AcpFacadeClient, GapListener, ResumeArgs } from '../acp-client';
import type { AcpPrompts } from '../acp-prompt-client';
import type { ReplayStage } from './acp-replay-stage';
import type { ChatStateEvent } from './chat-thread-state';

/** The `AcpFacadeClient` surface the plane needs — narrowed so a test double doesn't reimplement the whole client. */
export interface AcpSessionClientPort {
  readonly connected?: boolean;
  /** Connects at once, past any pending wait; rejects with `NotSentError` when it cannot. */
  connectNow(): Promise<void>;
  historyTrim?: AcpFacadeClient['historyTrim'];
  historyAround?: AcpFacadeClient['historyAround'];
  subagentHistoryPage?: AcpFacadeClient['subagentHistoryPage'];
  onCapabilitiesChanged?(listener: CapabilitiesListener): () => void;
  onSessionUpdate(listener: SessionUpdateListener): () => void;
  /** The root session a child session (subagent) belongs to; a root or unknown session is its own. */
  rootSessionOf?(sessionId: string): string;
  onPermissionRequest(listener: PermissionRequestListener): () => void;
  onElicitationRequest(listener: ElicitationRequestListener): () => void;
  onRequestCancelled(listener: RequestCancelledListener): () => void;
  /** The provider call is being retried (todo #406) — absent on a client or daemon that predates the notification. */
  onRetryStatus?(listener: RetryStatusListener): () => void;
  onTranscriptCleared(listener: TranscriptClearedListener): () => void;
  onQueueState(listener: QueueStateListener): () => void;
  onResync(listener: ResyncListener): () => void;
  /** Advances the durable revision cursor outside a resume round trip (todo #377) — absent on a daemon that predates the capability. */
  onCursor?(listener: CursorListener): () => void;
  /** `_mainframe.dev/turn_update` and each `turn_rows` row (todo #467) — absent on a client that never opts into turn rows. */
  onTurnRow?(listener: TurnRowListener): () => void;
  /** A `turn_rows` snapshot message could not be read (todo #467) — absent on a client that never opts into turn rows. */
  onSnapshotRejected?(listener: SnapshotRejectedListener): () => void;
  /** The first `turn_rows` message of a resume snapshot — absent on a client that never opts into turn rows. */
  onSnapshotStart?(listener: SnapshotStartListener): () => void;
  onGap(listener: GapListener): () => void;
  readonly prompts: Pick<AcpPrompts, 'start' | 'extensions' | 'drafts'>;
  cancel(sessionId: string): void;
  /** `session/resume`: every frame the session receives before the reply belongs to that resume. */
  resume(args: ResumeArgs): Promise<ResumeSessionResponse>;
  historyPage?(params: HistoryPageParams, apply: (page: HistoryPageResult) => void): Promise<unknown>;
  subagentHistoryExport?(sessionId: string, agentId: string, workflowRunId?: string): Promise<string>;
  historySearch?(sessionId: string, query: string): Promise<HistorySearchResult>;
  respondPermission(id: JsonRpcRequestId, response: RequestPermissionResponse): void;
  respondElicitation(id: JsonRpcRequestId, response: CreateElicitationResponse): void;
  /** Drop this session's live stream on the daemon (D2 dormancy) — `_mainframe.dev/session_detach`. Its work keeps running. */
  detach(sessionId: string): void;
  /** `session/close`: stop the session's work and end its membership here. Never used for a tab switch. */
  closeSession?(sessionId: string): Promise<void>;
  /** Where a non-project session's directory lives — `null` before negotiation or on a daemon without one. */
  readonly sessionCapabilities?: SessionCapabilitiesMeta | null;
  /** The daemon's advertised `_mainframe.dev` capabilities — `null`/absent on a pre-capability daemon (legacy path). */
  readonly mainframeCapabilities?: MainframeCapabilities | null;
  /** Bumped on every new underlying connection (`acp-client.ts`) — distinguishes a reconnect from a live-socket gap on the SAME connection. */
  readonly connectionGeneration: number;
}

export interface AcpSessionAttachmentHost {
  /** The session's absolute working directory on the daemon's machine, which every `session/resume` must name. */
  resolveSessionCwd(): Promise<string>;
  onResumeStarted?(): void;
  onSubscriptionConfirmed?(): void;
  /** A `session/resume` got `-32002`: this connection's profile no longer holds the session. */
  onSessionNotFound?(): void;
  /** A live `notice`: transient information about the session, never replayed. */
  onNotice?(notice: Extract<SessionUpdate, { sessionUpdate: 'notice' }>): void;
  /** How many sends this client has started; buffered replay frames keep the count from when they arrived. */
  sendRevision?(): number | undefined;
  getChatId(): string;
  dispatch(event: ChatStateEvent): void;
  isDisposed(): boolean;
  /** The next `session/resume` cursor for this chat (todo #377) — collapses the revision-vs-item-vs-start choice `reactivate()`/`resumeFromGap()` used to each re-derive inline. */
  nextReplayFrom(capabilities: MainframeCapabilities | null | undefined): ReplayCursor;
  invalidateHistory?(): void;
  historyWindow?(cursor: ReplayCursor): HistoryWindow;
  setHistory?(history: HistoryState | undefined): void;
  resetSettledCursor(): void;
  /** `needs-replay`, `transcript_cleared`, and a resync each invalidate the durable revision cursor outright (todo #377) — the next full replay's own reply seeds a fresh one via `completeReplay()`. */
  clearDurableCursor(): void;
  /** `_mainframe.dev/cursor` (todo #377) — the tracker itself enforces epoch/revision ordering; call only when no replay window or resume is in flight (the attachment's own gate, not this method's). */
  advanceCursorFromNotification(cursor: RevisionCursor): void;
  /** Legacy path, and the immediate wipe a real `transcript_cleared` does before its reattach. */
  resetAccumulator(): void;
  hasAccumulatedItems(): boolean;
  onSessionUpdate(update: SessionUpdate): void;
  /** What the daemon says of a turn beside its items (todo #467), routed like the items: to the open full stage, else live. */
  onTurnRow(info: TurnRowInfo): void;
  onPermissionRequest(rpcId: JsonRpcRequestId, request: RequestPermissionRequest): void;
  onElicitationRequest(rpcId: JsonRpcRequestId, request: FormElicitationRequest): void;
  /** The daemon withdrew this session's request: answered elsewhere, or its turn ended. */
  onRequestCancelled(rpcId: JsonRpcRequestId): void;
  /** A resume reply arrived: its window's own stage, an off-screen accumulator (full) or a marker that the visible accumulator is catching up (cursor). Its buffered frames apply through it next. */
  beginReplay(opts: { full: boolean }): ReplayStage;
  /** Every buffered frame of that window applied: publish (full) or finish (cursor) THAT stage, never another window's. */
  completeReplay(stage: ReplayStage): void;
  /** A stage that must not publish: its staging is thrown away and the visible transcript is untouched. */
  discardReplay(stage: ReplayStage): void;
}

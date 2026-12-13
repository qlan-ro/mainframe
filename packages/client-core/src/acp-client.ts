import type { AcpRuntime } from './acp-runtime';
import type { ClientSocketFactory } from './endpoint';
import { NotSentError } from './not-sent-error';
import {
  requestHistoryAround,
  requestHistoryPage,
  requestHistoryTrim,
  requestHistorySearch,
  requestSubagentExport,
  type SubagentPageParams,
} from './acp-history-client';
import {
  type CancelSessionNotification,
  type HistoryAroundParams,
  type HistoryTrimParams,
  type HistoryPageParams,
  type HistoryPageResult,
  type HistoryWindow,
  InitializeResponseSchema,
  type InitializeResponse,
  type JsonRpcRequestId,
  MAINFRAME_META_NAMESPACE,
  type MainframeCapabilities,
  PINNED_PROTOCOL_VERSION,
  type PromptRequest,
  type PromptResponse,
  PromptResponseSchema,
  type ReplayCursor,
  type RequestPermissionResponse,
  type ResumeSessionRequest,
  type ResumeSessionResponse,
  ResumeSessionResponseSchema,
} from '@qlan-ro/mainframe-types';
import {
  AcpCapabilityState,
  initializeRequest,
  parseCapabilities,
  type CapabilitiesListener,
} from './acp-capability-state';
import { HeartbeatWatchdog } from './acp-heartbeat-watchdog';
import {
  AcpNotificationRouter,
  type CompactionListener,
  type CursorListener,
  type GateResolvedListener,
  type PermissionRequestListener,
  type QueueStateListener,
  type ReplayCompleteListener,
  type ResyncListener,
  type RetryStatusListener,
  type SessionUpdateListener,
  type SnapshotRejectedListener,
  type TranscriptClearedListener,
  type TurnRowListener,
} from './acp-notification-router';
import { RpcConnection } from './acp-rpc-connection';
const DEFAULTS = { heartbeatIntervalMs: 15_000, reconnectBaseDelayMs: 1_000, reconnectMaxDelayMs: 15_000 };
export type { ReplayCursor };
export type GapListener = () => void;

export interface AcpFacadeClientDeps {
  /** Resolved on every connection attempt so reconnects can follow a changed daemon target. */
  url: () => string;
  createSocket: ClientSocketFactory;
  clientInfo: { name: string; version: string };
}
export class AcpFacadeClient {
  private connection: RpcConnection | null = null;
  private watchdog: HeartbeatWatchdog | null = null;
  private readonly capabilities = new AcpCapabilityState();
  private connectAttempt = 0;
  private connectPromise: Promise<InitializeResponse> | null = null;
  private reconnectTimer: (() => void) | null = null;
  private reconnectDelayMs = DEFAULTS.reconnectBaseDelayMs;
  private manuallyClosed = false;
  private generation = 0;
  private readonly router: AcpNotificationRouter;
  private readonly gapListeners = new Set<GapListener>();
  constructor(
    private readonly deps: AcpFacadeClientDeps,
    private readonly runtime: AcpRuntime,
  ) {
    this.router = new AcpNotificationRouter(
      runtime,
      (sequence) => this.watchdog?.observe(sequence),
      (id, code, message) => this.connection?.respondError(id, code, message),
    );
  }
  get mainframeCapabilities(): MainframeCapabilities | null {
    return this.capabilities.current;
  }
  onCapabilitiesChanged(listener: CapabilitiesListener): () => void {
    return this.capabilities.subscribe(listener);
  }
  /** Distinguishes a live-socket gap from a reconnect that already installed a new socket. */
  get connectionGeneration(): number {
    return this.generation;
  }
  get connected(): boolean {
    return this.connection !== null;
  }
  ensureConnected(): Promise<InitializeResponse> {
    this.manuallyClosed = false;
    if (this.connectPromise) return this.connectPromise;
    const attempt = this.connect().catch((error: unknown) => {
      if (this.connectPromise === attempt) this.connectPromise = null;
      throw error;
    });
    this.connectPromise = attempt;
    return attempt;
  }
  async connect(): Promise<InitializeResponse> {
    const attempt = ++this.connectAttempt;
    const url = this.deps.url();
    const connection = new RpcConnection(url, this.deps.createSocket, this.runtime);
    connection.onNotification((n) => {
      if (this.connection === connection) this.router.handleNotification(n);
    });
    connection.onRequest((r) => {
      if (this.connection === connection) this.router.handleRequest(r);
    });
    connection.onClose(() => this.handleClose(connection));
    try {
      await connection.open();
      const request = initializeRequest(this.deps.clientInfo, this.runtime.binary !== undefined);
      let response!: InitializeResponse;
      await connection.sendRequest('initialize', request, (result) => {
        if (attempt !== this.connectAttempt) throw new Error('[acp-client] initialization superseded');
        response = this.acceptInitialize(connection, result);
      });
      return response;
    } catch (error) {
      connection.close();
      throw error;
    }
  }
  disconnect(): void {
    this.connectAttempt += 1;
    this.manuallyClosed = true;
    if (this.reconnectTimer !== null) {
      this.reconnectTimer();
      this.reconnectTimer = null;
    }
    this.connectPromise = null;
    this.watchdog?.stop();
    this.watchdog = null;
    this.connection?.close();
    this.connection = null;
  }
  async prompt(sessionId: string, text: string, extra?: Pick<PromptRequest, '_meta'>): Promise<PromptResponse> {
    const request: PromptRequest = { sessionId, prompt: [{ type: 'text', text }], ...extra };
    const result = await this.requireConnection().sendRequest('session/prompt', request);
    return PromptResponseSchema.parse(result);
  }
  cancel(sessionId: string): void {
    const notification: CancelSessionNotification = { sessionId };
    this.requireConnection().sendNotification('session/cancel', notification);
  }
  /** Best effort after disconnect, since dropping the socket already detached its streams. */
  detach(sessionId: string): void {
    if (!this.connected) return;
    this.requireConnection().sendNotification('_mainframe.dev/session_detach', { sessionId });
  }
  async resume(
    sessionId: string,
    cwd: string,
    replayFrom?: ReplayCursor,
    window?: HistoryWindow,
    historyRetry?: true | string,
  ): Promise<ResumeSessionResponse> {
    const request: ResumeSessionRequest = { sessionId, cwd, ...(replayFrom !== undefined ? { replayFrom } : {}) };
    const windowed =
      this.mainframeCapabilities?.windowedHistory &&
      this.mainframeCapabilities.revisionCursors &&
      this.mainframeCapabilities.replayComplete &&
      this.mainframeCapabilities.itemCreationMarkers;
    if (windowed || historyRetry !== undefined) {
      request._meta = {
        [MAINFRAME_META_NAMESPACE]: {
          ...(windowed ? { window: window ?? { containers: 40 } } : {}),
          ...(historyRetry !== undefined ? { historyRetry } : {}),
        },
      };
    }
    const result = await this.requireConnection().sendRequest('session/resume', request);
    return ResumeSessionResponseSchema.parse(result);
  }
  historyPage(params: HistoryPageParams, apply: (page: HistoryPageResult) => void): Promise<unknown> {
    return requestHistoryPage(this.requireConnection(), params, apply);
  }
  historyTrim(params: HistoryTrimParams) {
    return requestHistoryTrim(this.requireConnection(), params);
  }
  historyAround(params: HistoryAroundParams) {
    return requestHistoryAround(this.requireConnection(), params);
  }
  subagentHistoryPage(params: SubagentPageParams, apply: (page: HistoryPageResult) => void) {
    return requestHistoryPage(this.requireConnection(), params, apply);
  }
  historySearch(sessionId: string, query: string) {
    return requestHistorySearch(this.requireConnection(), sessionId, query);
  }
  subagentHistoryExport(sessionId: string, agentId: string, workflowRunId?: string) {
    return requestSubagentExport(this.requireConnection(), { sessionId, agentId, workflowRunId });
  }
  respondPermission(id: JsonRpcRequestId, response: RequestPermissionResponse): void {
    this.requireConnection().respond(id, response);
  }
  onSessionUpdate(listener: SessionUpdateListener): () => void {
    return this.router.onSessionUpdate(listener);
  }
  onUnknownSessionUpdate: AcpNotificationRouter['onUnknownSessionUpdate'] = (l) =>
    this.router.onUnknownSessionUpdate(l);
  onPermissionRequest(listener: PermissionRequestListener): () => void {
    return this.router.onPermissionRequest(listener);
  }
  onGateResolved(listener: GateResolvedListener): () => void {
    return this.router.onGateResolved(listener);
  }
  onCompaction(listener: CompactionListener): () => void {
    return this.router.onCompaction(listener);
  }
  /** Retry status is transient and never replayed. */
  onRetryStatus(listener: RetryStatusListener): () => void {
    return this.router.onRetryStatus(listener);
  }
  onTranscriptCleared(listener: TranscriptClearedListener): () => void {
    return this.router.onTranscriptCleared(listener);
  }
  onQueueState(listener: QueueStateListener): () => void {
    return this.router.onQueueState(listener);
  }
  /** Front eviction requires replay while preserving the transcript already on screen. */
  onResync(listener: ResyncListener): () => void {
    return this.router.onResync(listener);
  }
  onReplayComplete(listener: ReplayCompleteListener): () => void {
    return this.router.onReplayComplete(listener);
  }
  onCursor(listener: CursorListener): () => void {
    return this.router.onCursor(listener);
  }
  onTurnRow(listener: TurnRowListener): () => void {
    return this.router.onTurnRow(listener);
  }
  /** An unreadable turn-row snapshot requires the session to cancel replay and resume. */
  onSnapshotRejected(listener: SnapshotRejectedListener): () => void {
    return this.router.onSnapshotRejected(listener);
  }
  onGap(listener: GapListener): () => void {
    this.gapListeners.add(listener);
    return () => this.gapListeners.delete(listener);
  }
  /** Install negotiation in the reply handler before the next session frame can dispatch. */
  private acceptInitialize(connection: RpcConnection, result: unknown): InitializeResponse {
    const response = InitializeResponseSchema.parse(result);
    if (response.protocolVersion !== PINNED_PROTOCOL_VERSION) {
      throw new Error(`[acp-client] daemon negotiated an unsupported protocol version ${response.protocolVersion}`);
    }
    const capabilities = parseCapabilities(response);
    this.connection = connection;
    this.generation += 1;
    this.reconnectDelayMs = DEFAULTS.reconnectBaseDelayMs;
    this.watchdog?.stop();
    this.armWatchdog(capabilities?.heartbeatIntervalMs ?? DEFAULTS.heartbeatIntervalMs);
    this.capabilities.replace(capabilities);
    return response;
  }
  private requireConnection(): RpcConnection {
    if (!this.connection) throw new NotSentError('[acp-client] not connected — call connect() first');
    return this.connection;
  }
  private armWatchdog(intervalMs: number): void {
    this.watchdog = new HeartbeatWatchdog(intervalMs, () => this.notifyGap(), this.runtime);
    this.watchdog.arm();
  }
  private notifyGap(): void {
    this.gapListeners.forEach((fn) => fn());
  }
  private handleClose(connection: RpcConnection): void {
    if (this.connection !== connection) return;
    this.watchdog?.stop();
    this.watchdog = null;
    this.connection = null;
    this.connectPromise = null;
    if (this.manuallyClosed) return;
    this.scheduleReconnect();
  }
  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null) return;
    const delay = this.reconnectDelayMs;
    this.reconnectDelayMs = Math.min(this.reconnectDelayMs * 2, DEFAULTS.reconnectMaxDelayMs);
    this.reconnectTimer = this.runtime.schedule(() => {
      this.reconnectTimer = null;
      this.ensureConnected()
        .then(() => this.notifyGap())
        .catch(() => this.scheduleReconnect());
    }, delay);
  }
}

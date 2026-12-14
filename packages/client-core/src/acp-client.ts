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
  type CreateElicitationResponse,
  type HistoryAroundParams,
  type HistoryTrimParams,
  type HistoryPageParams,
  type HistoryPageResult,
  type InitializeResponse,
  type JsonRpcRequestId,
  type ListSessionsRequest,
  type MainframeCapabilities,
  type NewSessionRequest,
  type ReplayCursor,
  type RequestPermissionResponse,
  type SessionCapabilitiesMeta,
} from '@qlan-ro/mainframe-types';
import * as sessions from './acp-session-requests';
import { SessionConfigStore, setConfigOption, type ConfigValue } from './sessions/session-config';
import {
  AcpCapabilityState,
  initializeRequest,
  negotiatedHeartbeatMs,
  readInitialize,
  type CapabilitiesListener,
} from './acp-capability-state';
import { HeartbeatWatchdog } from './acp-heartbeat-watchdog';
import { AcpNotificationRouter } from './acp-notification-router';
import { AcpChildSessions } from './acp-child-sessions';
import { AcpInboundRequests, type InboundMethod } from './acp-inbound-requests';
import { RpcConnection } from './acp-rpc-connection';
import { SessionCommandStore } from './sessions/session-commands';
import { ReconnectBackoff } from './acp-reconnect-backoff';
import { AcpPrompts } from './acp-prompt-client';
export type { ReplayCursor };
export type { ResumeArgs } from './acp-session-requests';
export type GapListener = () => void;

export interface AcpFacadeClientDeps {
  url: () => string;
  createSocket: ClientSocketFactory;
  clientInfo: { name: string; version: string };
  /** Advertise `capabilities.elicitation.form`: only a client that renders `elicitation/create` forms. */
  forms?: boolean;
}
export class AcpFacadeClient {
  private connection: RpcConnection | null = null;
  private watchdog: HeartbeatWatchdog | null = null;
  private readonly capabilities = new AcpCapabilityState();
  private connectAttempt = 0;
  private connectPromise: Promise<InitializeResponse> | null = null;
  private manuallyClosed = false;
  private generation = 0;
  private readonly router: AcpNotificationRouter;
  private readonly inbound: AcpInboundRequests;
  private readonly children = new AcpChildSessions();
  private readonly gapListeners = new Set<GapListener>();
  private readonly backoff: ReconnectBackoff;
  readonly prompts = new AcpPrompts(() => this.requireConnection());
  /** The slash commands of each session set up on this client. */
  readonly commands: SessionCommandStore;
  readonly config: SessionConfigStore;
  constructor(
    private readonly deps: AcpFacadeClientDeps,
    private readonly runtime: AcpRuntime,
  ) {
    this.backoff = new ReconnectBackoff(runtime);
    this.inbound = new AcpInboundRequests(
      runtime,
      {
        result: (id, result) => this.connection?.respond(id, result),
        error: (id, code, message) => this.connection?.respondError(id, code, message),
      },
      deps.forms === true,
    );
    this.router = new AcpNotificationRouter(
      runtime,
      (sequence) => this.watchdog?.observe(sequence),
      this.inbound,
      this.children,
    );
    this.commands = new SessionCommandStore((listener) => this.router.onSessionUpdate(listener));
    this.config = new SessionConfigStore((listener) => this.router.onSessionUpdate(listener));
  }
  get mainframeCapabilities(): MainframeCapabilities | null {
    return this.capabilities.current;
  }
  /** `capabilities.session._meta["_mainframe.dev"]` of the live negotiation: where a non-project session starts. */
  get sessionCapabilities(): SessionCapabilitiesMeta | null {
    return this.capabilities.session;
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
      const request = initializeRequest(this.deps.clientInfo, {
        binaryHistoryFrames: this.runtime.binary !== undefined,
        forms: this.deps.forms === true,
      });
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
    this.backoff.cancel();
    this.connectPromise = null;
    this.stopWatchdog();
    this.connection?.close();
    this.connection = null;
    this.inbound.reset();
  }
  cancel(sessionId: string): void {
    const notification: CancelSessionNotification = { sessionId };
    this.requireConnection().sendNotification('session/cancel', notification);
  }
  /** Best effort after disconnect, since dropping the socket already detached its streams. */
  detach(sessionId: string): void {
    this.config.forget(sessionId);
    if (this.connected) this.requireConnection().sendNotification('_mainframe.dev/session_detach', { sessionId });
  }
  newSession(request: NewSessionRequest) {
    return sessions.newSession(this.requireConnection(), request, this);
  }
  listSessions(request?: ListSessionsRequest) {
    return sessions.listSessions(this.requireConnection(), request);
  }
  listAllSessions(request?: Omit<ListSessionsRequest, 'cursor'>) {
    return sessions.listAllSessions(this.requireConnection(), request);
  }
  /** Stops the session's work and ends its membership here, unlike `detach`. */
  closeSession(sessionId: string): Promise<void> {
    return sessions.closeSession(this.requireConnection(), sessionId, this);
  }
  /** Any session of this profile, active here or not. Resolves to the stored title, which the caller should show. */
  setSessionTitle(sessionId: string, title: string): Promise<string> {
    return sessions.setSessionTitle(this.requireConnection(), this.capabilities.methods, { sessionId, title });
  }
  /** Unlike `closeSession`, the session is gone for good, on every connection; an unknown one counts as deleted. */
  deleteSession(sessionId: string): Promise<void> {
    return sessions.deleteSession(this.requireConnection(), this.capabilities.methods, { sessionId }, this);
  }
  /** Makes the session active on this connection; history frames, if asked for, arrive before the reply. */
  resume(args: sessions.ResumeArgs) {
    return sessions.resumeSession(this.requireConnection(), args, this.mainframeCapabilities, this);
  }
  setConfigOption(sessionId: string, configId: string, value: ConfigValue) {
    return setConfigOption(this.requireConnection(), sessionId, configId, value, this.config);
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
  /** A late answer, to a request already answered or withdrawn, is dropped. */
  respondPermission(id: JsonRpcRequestId, response: RequestPermissionResponse): void {
    this.answer(id, 'session/request_permission', response);
  }
  respondElicitation(id: JsonRpcRequestId, response: CreateElicitationResponse): void {
    this.answer(id, 'elicitation/create', response);
  }
  /** The root session `sessionId` belongs to: a child resolves through the parents that announced it. */
  rootSessionOf(sessionId: string): string {
    return this.children.rootOf(sessionId);
  }
  onSessionUpdate: AcpNotificationRouter['onSessionUpdate'] = (l) => this.router.onSessionUpdate(l);
  onUnknownSessionUpdate: AcpNotificationRouter['onUnknownSessionUpdate'] = (l) =>
    this.router.onUnknownSessionUpdate(l);
  onPermissionRequest: AcpInboundRequests['onPermissionRequest'] = (l) => this.inbound.onPermissionRequest(l);
  onElicitationRequest: AcpInboundRequests['onElicitationRequest'] = (l) => this.inbound.onElicitationRequest(l);
  /** The daemon withdrew a request this client had not answered: another client answered it, or the turn ended. */
  onRequestCancelled: AcpInboundRequests['onRequestCancelled'] = (l) => this.inbound.onRequestCancelled(l);
  /** Retry status is transient and never replayed. */
  onRetryStatus: AcpNotificationRouter['onRetryStatus'] = (l) => this.router.onRetryStatus(l);
  onTranscriptCleared: AcpNotificationRouter['onTranscriptCleared'] = (l) => this.router.onTranscriptCleared(l);
  onQueueState: AcpNotificationRouter['onQueueState'] = (l) => this.router.onQueueState(l);
  /** Front eviction requires replay while preserving the transcript already on screen. */
  onResync: AcpNotificationRouter['onResync'] = (l) => this.router.onResync(l);
  /** A `turn_rows` snapshot's first message: whatever reached the session before it is not part of the replay. */
  onSnapshotStart: AcpNotificationRouter['onSnapshotStart'] = (l) => this.router.onSnapshotStart(l);
  onCursor: AcpNotificationRouter['onCursor'] = (l) => this.router.onCursor(l);
  onTurnRow: AcpNotificationRouter['onTurnRow'] = (l) => this.router.onTurnRow(l);
  /** An unreadable turn-row snapshot requires the session to cancel replay and resume. */
  onSnapshotRejected: AcpNotificationRouter['onSnapshotRejected'] = (l) => this.router.onSnapshotRejected(l);
  onGap(listener: GapListener): () => void {
    this.gapListeners.add(listener);
    return () => this.gapListeners.delete(listener);
  }
  /** Install negotiation in the reply handler before the next session frame can dispatch. */
  private acceptInitialize(connection: RpcConnection, result: unknown): InitializeResponse {
    const { response, ...negotiated } = readInitialize(result);
    this.connection = connection;
    this.inbound.reset();
    this.children.reset();
    this.config.clear();
    this.prompts.negotiate(response, negotiated.capabilities?.queuedPrompts === true);
    this.generation += 1;
    this.backoff.reset();
    this.stopWatchdog();
    const heartbeatMs = negotiatedHeartbeatMs(negotiated.capabilities);
    if (heartbeatMs !== null) this.armWatchdog(heartbeatMs);
    this.capabilities.replace(negotiated);
    return response;
  }
  private answer(id: JsonRpcRequestId, method: InboundMethod, result: unknown): void {
    const connection = this.requireConnection();
    if (this.inbound.take(id, method)) connection.respond(id, result);
  }
  private requireConnection(): RpcConnection {
    if (!this.connection) throw new NotSentError('[acp-client] not connected — call connect() first');
    return this.connection;
  }
  private stopWatchdog(): void {
    this.watchdog?.stop();
    this.watchdog = null;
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
    this.stopWatchdog();
    this.connection = null;
    this.inbound.reset();
    this.connectPromise = null;
    if (this.manuallyClosed) return;
    this.scheduleReconnect();
  }
  private scheduleReconnect(): void {
    this.backoff.schedule(() => {
      this.ensureConnected()
        .then(() => this.notifyGap())
        .catch(() => this.scheduleReconnect());
    });
  }
}

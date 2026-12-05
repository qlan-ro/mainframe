/**
 * ACP v2 chat-facade client: `/acp/{profile}` JSON-RPC over WS, handshake,
 * session prompt/cancel/resume, permission gates, reconnect with backoff,
 * and the heartbeat/gap-resume sync contract. One client per adapter
 * profile per server, multiplexing every chat of that adapter
 * (`clients.ts`). Session-state accumulation lives in `session.ts`; this
 * module only speaks the wire protocol. Ported from the desktop client.
 */
import type {
  CancelSessionNotification,
  HistoryPageParams,
  HistorySearchResult,
  HistoryWindow,
  InitializeResponse,
  JsonRpcRequestId,
  MainframeCapabilities,
  PromptRequest,
  PromptResponse,
  RequestPermissionResponse,
  ResumeSessionRequest,
  ResumeSessionResponse,
} from '@qlan-ro/mainframe-types';
import { MAINFRAME_META_NAMESPACE, PromptResponseSchema, ResumeSessionResponseSchema } from '@qlan-ro/mainframe-types';
import { windowedHistoryActive } from './capabilities';
import { requestHistoryPage, requestHistorySearch, type HistoryPage } from './history-client';
import { ResumeDeliveryRegistry } from './resume-delivery';
import type { ResumeObserver } from './resume-delivery-types';
import { FacadeConnection, type AcpFacadeClientDeps } from './facade-connection';
import {
  AcpNotificationRouter,
  type CursorListener,
  type GateResolvedListener,
  type PermissionRequestListener,
  type QueueStateListener,
  type ResyncListener,
  type ReplayCompleteListener,
  type SessionUpdateListener,
  type TranscriptClearedListener,
} from './notification-router';

export type ReplayCursor =
  { type: 'start' } | { type: 'item'; itemId: string } | { type: 'revision'; epoch: string; revision: number };
export type GapListener = () => void;

export type { AcpFacadeClientDeps } from './facade-connection';

export class AcpFacadeClient {
  private readonly connection: FacadeConnection;
  private readonly deliveries = new ResumeDeliveryRegistry();
  private readonly router = new AcpNotificationRouter(
    (sequence) => this.connection.observeHeartbeat(sequence),
    (id, code, message) => this.connection.requireConnection().respondError(id, code, message),
    this.deliveries,
  );

  constructor(
    readonly profile: string,
    deps: AcpFacadeClientDeps,
  ) {
    this.connection = new FacadeConnection(deps, {
      notification: (frame) => this.router.handleNotification(frame),
      request: (frame) => this.router.handleRequest(frame),
      generationChanged: (generation) => this.deliveries.changeConnection(generation),
    });
  }

  get mainframeCapabilities(): MainframeCapabilities | null {
    return this.connection.mainframeCapabilities;
  }
  get connectionGeneration(): number {
    return this.connection.connectionGeneration;
  }
  get connected(): boolean {
    return this.connection.connected;
  }
  ensureConnected(): Promise<InitializeResponse> {
    return this.connection.ensureConnected();
  }
  connect(): Promise<InitializeResponse> {
    return this.connection.connect();
  }
  pause(): void {
    this.connection.pause();
  }
  wake(): void {
    this.connection.wake();
  }
  disconnect(): void {
    this.connection.disconnect();
  }

  async prompt(sessionId: string, text: string, extra?: Pick<PromptRequest, '_meta'>): Promise<PromptResponse> {
    const request: PromptRequest = { sessionId, prompt: [{ type: 'text', text }], ...extra };
    const result = await this.connection.requireConnection().sendRequest('session/prompt', request);
    return PromptResponseSchema.parse(result);
  }

  cancel(sessionId: string): void {
    const notification: CancelSessionNotification = { sessionId };
    this.connection.requireConnection().sendNotification('session/cancel', notification);
  }

  /** Best-effort: a disconnected client has nothing to notify — the daemon already lost it. */
  detach(sessionId: string): void {
    this.deliveries.cancelSession(sessionId);
    if (!this.connected) return;
    this.connection.requireConnection().sendNotification('_mainframe.dev/session_detach', { sessionId });
  }

  async resume(
    sessionId: string,
    cwd: string,
    replayFrom?: ReplayCursor,
    observer?: ResumeObserver,
    window?: HistoryWindow,
  ): Promise<ResumeSessionResponse> {
    const request: ResumeSessionRequest = { sessionId, cwd, ...(replayFrom !== undefined ? { replayFrom } : {}) };
    if (window !== undefined && windowedHistoryActive(this.mainframeCapabilities)) {
      request._meta = { [MAINFRAME_META_NAMESPACE]: { window } };
    }
    const rpc = this.connection.requireConnection();
    const delivery = this.deliveries.open(
      sessionId,
      this.connectionGeneration,
      this.mainframeCapabilities?.replayComplete === true,
      observer,
    );
    const result = await rpc.sendRequest(
      'session/resume',
      request,
      (raw) => {
        try {
          this.deliveries.accept(delivery, ResumeSessionResponseSchema.parse(raw));
        } catch (error) {
          this.deliveries.failReply(delivery);
          throw error;
        }
      },
      () => this.deliveries.reject(delivery),
    );
    return ResumeSessionResponseSchema.parse(result);
  }

  historyPage(params: HistoryPageParams, apply: (page: HistoryPage) => void): Promise<unknown> {
    return requestHistoryPage(this.connection.requireConnection(), params, apply);
  }

  historySearch(sessionId: string, query: string): Promise<HistorySearchResult> {
    return requestHistorySearch(this.connection.requireConnection(), sessionId, query);
  }

  cancelResumeOwner(owner: object): void {
    this.deliveries.cancelOwner(owner);
  }

  respondPermission(id: JsonRpcRequestId, response: RequestPermissionResponse): void {
    this.connection.requireConnection().respond(id, response);
  }

  onSessionUpdate(listener: SessionUpdateListener): () => void {
    return this.router.onSessionUpdate(listener);
  }

  onPermissionRequest(listener: PermissionRequestListener): () => void {
    return this.router.onPermissionRequest(listener);
  }

  onGateResolved(listener: GateResolvedListener): () => void {
    return this.router.onGateResolved(listener);
  }

  onTranscriptCleared(listener: TranscriptClearedListener): () => void {
    return this.router.onTranscriptCleared(listener);
  }

  onQueueState(listener: QueueStateListener): () => void {
    return this.router.onQueueState(listener);
  }

  onResync(listener: ResyncListener): () => void {
    return this.router.onResync(listener);
  }

  onReplayComplete(listener: ReplayCompleteListener): () => void {
    return this.router.onReplayComplete(listener);
  }

  onCursor(listener: CursorListener): () => void {
    return this.router.onCursor(listener);
  }

  onGap(listener: GapListener): () => void {
    return this.connection.onGap(listener);
  }
}

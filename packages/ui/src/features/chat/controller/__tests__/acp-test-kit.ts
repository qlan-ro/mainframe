/**
 * Shared fixtures for the AcpChatController / AcpSessionPlane test family.
 * NOT a `.test.ts` file — vitest's include glob only picks up `*.test.ts(x)`,
 * so this module contributes no test cases of its own.
 *
 * `vi.mock(...)` calls stay in each test file (vitest hoists them per-module,
 * so a shared mock here would not apply to the importing file) — only the
 * fixture builders and the fake ACP client/WS live here.
 */
import { vi } from 'vitest';
import type { AppendMessage } from '@assistant-ui/react';
import type {
  Chat,
  ClientEvent,
  DaemonEvent,
  MainframeCapabilities,
  QueuedMessageRef,
  JsonRpcRequestId,
  PromptRequest,
  PromptResponse,
  RequestPermissionRequest,
  RequestPermissionResponse,
  ResumeSessionResponse,
  RevisionCursor,
  SessionUpdate,
} from '@qlan-ro/mainframe-types';
import type { DaemonWsClient } from '../../../../lib/daemon/ws-client';
import type { GapListener, ReplayCursor } from '../../../../lib/daemon/acp-client';
import type {
  CursorListener,
  GateResolvedListener,
  PermissionRequestListener,
  CompactionListener,
  QueueStateListener,
  ReplayCompleteListener,
  ResyncListener,
  SessionUpdateListener,
  SnapshotRejectedListener,
  TranscriptClearedListener,
  TurnRowListener,
} from '../../../../lib/daemon/acp-notification-router';
import type { TurnRowInfo } from '../../../../lib/daemon/acp-turn-rows';
import { AcpChatController, type AcpClientHandle } from '../acp-chat-controller';

export const CHAT_ID = 'chat-abc';
export const PORT = 9999;

// ---------------------------------------------------------------------------
// Fake ACP facade client — the `resolveClient` test seam.
// ---------------------------------------------------------------------------

export interface FakeAcpClient extends AcpClientHandle {
  readonly promptCalls: Array<{ sessionId: string; text: string; extra?: Pick<PromptRequest, '_meta'> }>;
  connected: boolean;
  readonly resumeCalls: Array<{ sessionId: string; cursor: ReplayCursor | undefined }>;
  readonly cancelCalls: string[];
  readonly respondCalls: Array<{ id: JsonRpcRequestId; response: RequestPermissionResponse }>;
  readonly detachCalls: string[];
  /** Controls the next resume() response's `_meta['_mainframe.dev']`. */
  nextResumeMeta: { itemCount?: number; fullReplay?: boolean; cursor?: RevisionCursor } | undefined;
  emitUpdate(sessionId: string, update: SessionUpdate): void;
  emitPermissionRequest(id: JsonRpcRequestId, request: RequestPermissionRequest): void;
  emitGateResolved(sessionId: string, requestId: string): void;
  emitCompaction(sessionId: string, phase: 'started' | 'done'): void;
  emitTranscriptCleared(sessionId: string): void;
  emitQueueState(sessionId: string, refs: QueuedMessageRef[]): void;
  emitResync(sessionId: string): void;
  /** `_mainframe.dev/replay_complete` (D4) — closes the oldest open replay window. `aborted` defaults to `false` (a normal close), matching the wire's "absent means not aborted". */
  emitReplayComplete(sessionId: string, aborted?: boolean): void;
  /** `_mainframe.dev/cursor` (todo #377) — advances the durable revision cursor outside a resume round trip. */
  emitCursor(sessionId: string, cursor: RevisionCursor): void;
  emitTurnRow(sessionId: string, info: TurnRowInfo): void;
  /** A `turn_rows` snapshot message the router could not read (todo #467). */
  emitSnapshotRejected(sessionId: string | undefined): void;
  /** A live-socket heartbeat/sequence gap — the connection is unchanged. */
  emitGap(): void;
  /**
   * A dead-socket reconnect: bumps `connectionGeneration` (mirroring
   * `AcpFacadeClient.connect()`'s own bump on every new connection) and
   * THEN fires the gap listeners, exactly like the real
   * `scheduleReconnect()`'s `.then(() => this.notifyGap())`. Distinct from
   * `emitGap()` so a test can exercise the reconnect-vs-live-gap
   * distinction `AcpSessionAttachment.resumeFromGap()` makes (finding 1).
   */
  emitReconnect(): void;
  /**
   * Bumps `connectionGeneration` WITHOUT firing the gap listeners — mirrors
   * a DIFFERENT caller's direct `ensureConnected()` landing a new connection
   * while THIS attachment's own `onGap` is still waiting on the dead
   * connection's scheduled-reconnect `notifyGap()`, which can lag behind by
   * its own backoff (finding 1's remaining path: a window opened in that
   * gap must be caught by `openWindow` itself, not only by the
   * `resumeFromGap` drain).
   */
  bumpConnectionGenerationSilently(): void;
}

/** Defaults to no capabilities (a pre-D3/D4 daemon) — every existing suite that doesn't opt in stays on the legacy path unchanged. */
export function makeFakeAcpClient(options: { capabilities?: MainframeCapabilities | null } = {}): FakeAcpClient {
  const updateListeners = new Set<SessionUpdateListener>();
  const permissionListeners = new Set<PermissionRequestListener>();
  const gateResolvedListeners = new Set<GateResolvedListener>();
  const compactionListeners = new Set<CompactionListener>();
  const transcriptClearedListeners = new Set<TranscriptClearedListener>();
  const queueStateListeners = new Set<QueueStateListener>();
  const resyncListeners = new Set<ResyncListener>();
  const replayCompleteListeners = new Set<ReplayCompleteListener>();
  const cursorListeners = new Set<CursorListener>();
  const turnRowListeners = new Set<TurnRowListener>();
  const snapshotRejectedListeners = new Set<SnapshotRejectedListener>();
  const gapListeners = new Set<GapListener>();
  let connectionGeneration = 0;

  const client: FakeAcpClient = {
    promptCalls: [],
    connected: true,
    resumeCalls: [],
    cancelCalls: [],
    respondCalls: [],
    detachCalls: [],
    nextResumeMeta: undefined,
    mainframeCapabilities: options.capabilities ?? null,
    get connectionGeneration() {
      return connectionGeneration;
    },

    ensureConnected: vi.fn().mockResolvedValue(undefined),

    onSessionUpdate(listener) {
      updateListeners.add(listener);
      return () => updateListeners.delete(listener);
    },
    onPermissionRequest(listener) {
      permissionListeners.add(listener);
      return () => permissionListeners.delete(listener);
    },
    onGateResolved(listener) {
      gateResolvedListeners.add(listener);
      return () => gateResolvedListeners.delete(listener);
    },
    onCompaction(listener) {
      compactionListeners.add(listener);
      return () => compactionListeners.delete(listener);
    },
    onTranscriptCleared(listener) {
      transcriptClearedListeners.add(listener);
      return () => transcriptClearedListeners.delete(listener);
    },
    onQueueState(listener) {
      queueStateListeners.add(listener);
      return () => queueStateListeners.delete(listener);
    },
    onResync(listener) {
      resyncListeners.add(listener);
      return () => resyncListeners.delete(listener);
    },
    onReplayComplete(listener) {
      replayCompleteListeners.add(listener);
      return () => replayCompleteListeners.delete(listener);
    },
    onCursor(listener) {
      cursorListeners.add(listener);
      return () => cursorListeners.delete(listener);
    },
    onTurnRow(listener) {
      turnRowListeners.add(listener);
      return () => turnRowListeners.delete(listener);
    },
    onSnapshotRejected(listener) {
      snapshotRejectedListeners.add(listener);
      return () => snapshotRejectedListeners.delete(listener);
    },
    onGap(listener) {
      gapListeners.add(listener);
      return () => gapListeners.delete(listener);
    },
    async prompt(sessionId, text, extra) {
      client.promptCalls.push({ sessionId, text, extra });
      return { _meta: {} } as PromptResponse;
    },
    cancel(sessionId) {
      client.cancelCalls.push(sessionId);
    },
    detach(sessionId) {
      client.detachCalls.push(sessionId);
    },
    async resume(sessionId, _cwd, cursor) {
      client.resumeCalls.push({ sessionId, cursor });
      const meta = client.nextResumeMeta;
      return (meta ? { _meta: { '_mainframe.dev': meta } } : {}) as ResumeSessionResponse;
    },
    respondPermission(id, response) {
      client.respondCalls.push({ id, response });
    },

    emitUpdate(sessionId, update) {
      for (const l of updateListeners) l(sessionId, update);
    },
    emitPermissionRequest(id, request) {
      for (const l of permissionListeners) l(id, request);
    },
    emitGateResolved(sessionId, requestId) {
      for (const l of gateResolvedListeners) l(sessionId, requestId);
    },
    emitCompaction(sessionId, phase) {
      for (const l of compactionListeners) l(sessionId, phase);
    },
    emitTranscriptCleared(sessionId) {
      for (const l of transcriptClearedListeners) l(sessionId);
    },
    emitQueueState(sessionId, refs) {
      for (const l of queueStateListeners) l(sessionId, refs);
    },
    emitResync(sessionId) {
      for (const l of resyncListeners) l(sessionId);
    },
    emitReplayComplete(sessionId, aborted = false) {
      for (const l of replayCompleteListeners) l(sessionId, aborted);
    },
    emitCursor(sessionId, cursor) {
      for (const l of cursorListeners) l(sessionId, cursor);
    },
    emitTurnRow(sessionId, info) {
      for (const l of turnRowListeners) l(sessionId, info);
    },
    emitSnapshotRejected(sessionId) {
      for (const l of snapshotRejectedListeners) l(sessionId);
    },
    emitGap() {
      for (const l of gapListeners) l();
    },
    emitReconnect() {
      connectionGeneration += 1;
      for (const l of gapListeners) l();
    },
    bumpConnectionGenerationSilently() {
      connectionGeneration += 1;
    },
  };

  return client;
}

// ---------------------------------------------------------------------------
// Fake side-band WS client — same shape the legacy suites used.
// ---------------------------------------------------------------------------

export interface FakeWs {
  fakeClient: DaemonWsClient;
  sentEvents: ClientEvent[];
  pushEvent: (event: DaemonEvent) => void;
  connectionListeners: Array<() => void>;
}

export function makeFakeWs(options: { connected?: boolean } = {}): FakeWs {
  const sentEvents: ClientEvent[] = [];
  const connectionListeners: Array<() => void> = [];
  let capturedHandler: ((event: DaemonEvent) => void) | null = null;

  const fakeClient: DaemonWsClient = {
    get connected() {
      return options.connected ?? true;
    },
    send(event: ClientEvent) {
      sentEvents.push(event);
    },
    onEvent(handler: (event: DaemonEvent) => void) {
      capturedHandler = handler;
      return () => {
        capturedHandler = null;
      };
    },
    subscribe: () => {},
    unsubscribe: () => {},
    subscribeConnection(listener: () => void) {
      connectionListeners.push(listener);
      return () => {
        const i = connectionListeners.indexOf(listener);
        if (i >= 0) connectionListeners.splice(i, 1);
      };
    },
    setPort: () => {},
    connect: () => {},
    disconnect: () => {},
  } as unknown as DaemonWsClient;

  return {
    fakeClient,
    sentEvents,
    connectionListeners,
    pushEvent(event: DaemonEvent) {
      if (!capturedHandler) throw new Error('onEvent handler not yet registered — call subscribeLive() first');
      capturedHandler(event);
    },
  };
}

// ---------------------------------------------------------------------------
// Message / chat fixtures
// ---------------------------------------------------------------------------

export function makeChat(overrides: Partial<Chat> = {}): Chat {
  return { id: CHAT_ID, adapterId: 'claude', projectId: 'p1', directoryMissing: false, ...overrides } as Chat;
}

export function makeMsg(text: string, attachments: NonNullable<AppendMessage['attachments']> = []): AppendMessage {
  return {
    role: 'user',
    content: text ? [{ type: 'text', text }] : [],
    attachments,
    parentId: null,
  } as unknown as AppendMessage;
}

export function makeCompleteAttachment(name: string): NonNullable<AppendMessage['attachments']>[number] {
  return {
    id: `att-${name}`,
    type: 'image',
    name,
    contentType: 'image/png',
    status: { type: 'complete' },
    content: [{ type: 'image', image: 'data:image/png;base64,aGVsbG8=' }],
  };
}

export async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

export function userMessageUpdate(messageId: string, text: string): SessionUpdate {
  return { sessionUpdate: 'user_message', messageId, content: [{ type: 'text', text }] };
}

// ---------------------------------------------------------------------------
// Controller factory — always injects a fake resolveClient so a test never
// falls through to the real `getAcpFacadeClient` (which would try to open an
// actual WebSocket in the test environment).
// ---------------------------------------------------------------------------

export interface ControllerRig {
  ctrl: AcpChatController;
  ws: FakeWs;
  acpClient: FakeAcpClient;
}

/**
 * `active` defaults to `true` (D2 dormancy, T33): most existing suites
 * predate the active/inactive facade split and assume the plane is live as
 * soon as the chat loads — matching the single-thread-focused default a
 * real session almost always has. Dormancy tests pass `active: false` and
 * drive `ctrl.setActive(...)` explicitly.
 */
export function makeController(
  chatId: string = CHAT_ID,
  options: { connected?: boolean; active?: boolean; capabilities?: MainframeCapabilities | null } = {},
): ControllerRig {
  const ws = makeFakeWs(options);
  const acpClient = makeFakeAcpClient({ capabilities: options.capabilities });
  const ctrl = new AcpChatController(chatId, PORT, ws.fakeClient, () => acpClient);
  if (options.active !== false) ctrl.setActive(true);
  return { ctrl, ws, acpClient };
}

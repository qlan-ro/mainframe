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
  CreateElicitationResponse,
  HistoryState,
  MainframeCapabilities,
  JsonRpcRequestId,
  RequestPermissionResponse,
  ResumeSessionResponse,
  RevisionCursor,
  SessionUpdate,
} from '@qlan-ro/mainframe-types';
import type {
  CursorListener,
  ElicitationRequestListener,
  PermissionRequestListener,
  QueueStateListener,
  RequestCancelledListener,
  ResyncListener,
  RetryStatusListener,
  SessionUpdateListener,
  SnapshotRejectedListener,
  SnapshotStartListener,
  TranscriptClearedListener,
  TurnRowListener,
  PromptExtensions,
} from '@qlan-ro/mainframe-client-core';
import { AcpChildSessions, NotSentError } from '@qlan-ro/mainframe-client-core';
import { makeFakeWs, type FakeWs } from './fake-chat-ws';
import { makeFakePrompts, type FakePromptCall, type FakePrompts } from './fake-acp-prompts';
export { makeFakeWs, type FakeWs } from './fake-chat-ws';
export { MAINFRAME_PROMPTS, type FakePromptCall } from './fake-acp-prompts';
import type { GapListener, ReplayCursor } from '../../../../lib/daemon/acp-client';
import { AcpChatController, type AcpClientHandle } from '../acp-chat-controller';

export const CHAT_ID = 'chat-abc';
export const PORT = 9999;
export const SESSION_CWD = '/projects/p1';
/** How `RpcConnection` rejects a request whose socket closed before the reply. */
const CONNECTION_CLOSED = { code: -32000, message: 'connection closed' };

export interface FakeAcpClient extends AcpClientHandle {
  connected: boolean;
  readonly prompts: FakePrompts;
  readonly promptCalls: FakePromptCall[];
  readonly resumeCalls: Array<{ sessionId: string; cursor: ReplayCursor | undefined; cwd: string }>;
  /** Holds each replaying `resume()` until `emitReplayComplete`, as the daemon answers only after the history. */
  holdReplay: boolean;
  readonly cancelCalls: string[];
  readonly respondCalls: Array<{ id: JsonRpcRequestId; response: RequestPermissionResponse }>;
  readonly elicitationCalls: Array<{ id: JsonRpcRequestId; response: CreateElicitationResponse }>;
  readonly detachCalls: string[];
  /** The `_meta['_mainframe.dev']` of every `resume()` reply until it is changed. */
  nextResumeMeta:
    { itemCount?: number; fullReplay?: boolean; cursor?: RevisionCursor; history?: HistoryState } | undefined;
  emitUpdate: SessionUpdateListener;
  emitPermissionRequest: PermissionRequestListener;
  emitElicitationRequest: ElicitationRequestListener;
  emitRequestCancelled: RequestCancelledListener;
  emitRetryStatus: RetryStatusListener;
  emitTranscriptCleared: TranscriptClearedListener;
  emitQueueState: QueueStateListener;
  emitResync: ResyncListener;
  /** The standard `replay_complete` update, then the reply to the session's oldest held `resume()`. */
  emitReplayComplete(sessionId: string): void;
  /** An error reply to the session's oldest held `resume()`, with no `replay_complete`. */
  refuseResume(sessionId: string): void;
  emitCursor: CursorListener;
  emitTurnRow: TurnRowListener;
  emitSnapshotRejected: SnapshotRejectedListener;
  emitSnapshotStart: SnapshotStartListener;
  /** A live-socket heartbeat/sequence gap — the connection is unchanged. */
  emitGap: GapListener;
  /** A dead-socket reconnect: a new connection generation, then the gap, like `scheduleReconnect()`. */
  emitReconnect(): void;
  /** Another caller's `ensureConnected()` landed a new connection; this chat's own gap has not fired yet. */
  bumpConnectionGenerationSilently(): void;
}

function channel<Args extends unknown[]>() {
  const listeners = new Set<(...args: Args) => void>();
  return {
    on(listener: (...args: Args) => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    emit(...args: Args) {
      for (const listener of listeners) listener(...args);
    },
  };
}

/** Defaults to no capabilities (a pre-D3/D4 daemon): a suite that doesn't opt in stays on the legacy path. */
export function makeFakeAcpClient(
  options: {
    capabilities?: MainframeCapabilities | null;
    holdReplay?: boolean;
    promptExtensions?: PromptExtensions;
  } = {},
): FakeAcpClient {
  const update = channel<Parameters<SessionUpdateListener>>();
  const permission = channel<Parameters<PermissionRequestListener>>();
  const elicitation = channel<Parameters<ElicitationRequestListener>>();
  const requestCancelled = channel<Parameters<RequestCancelledListener>>();
  const retryStatus = channel<Parameters<RetryStatusListener>>();
  const transcriptCleared = channel<Parameters<TranscriptClearedListener>>();
  const queueState = channel<Parameters<QueueStateListener>>();
  const resync = channel<Parameters<ResyncListener>>();
  const cursor = channel<Parameters<CursorListener>>();
  const turnRow = channel<Parameters<TurnRowListener>>();
  const snapshotRejected = channel<Parameters<SnapshotRejectedListener>>();
  const snapshotStart = channel<Parameters<SnapshotStartListener>>();
  const held: Array<{ sessionId: string; answer: () => void; refuse: (error: unknown) => void }> = [];
  const dropHeld = () => held.splice(0).forEach((entry) => entry.refuse(CONNECTION_CLOSED));
  const gap = channel<Parameters<GapListener>>();
  const children = new AcpChildSessions();
  let connectionGeneration = 0;
  const promptCalls: FakePromptCall[] = [];

  const client: FakeAcpClient = {
    connected: true,
    promptCalls,
    resumeCalls: [],
    holdReplay: options.holdReplay ?? false,
    cancelCalls: [],
    respondCalls: [],
    elicitationCalls: [],
    detachCalls: [],
    nextResumeMeta: undefined,
    mainframeCapabilities: options.capabilities ?? null,
    get connectionGeneration() {
      return connectionGeneration;
    },

    ensureConnected: vi.fn().mockResolvedValue(undefined),
    connectNow: vi.fn(async () => {
      if (!client.connected) throw new NotSentError('acp connection failed to open');
    }),
    prompts: makeFakePrompts(
      promptCalls,
      options.promptExtensions,
      () => client.mainframeCapabilities?.queuedPrompts === true,
    ),
    cancel: (sessionId) => void client.cancelCalls.push(sessionId),
    detach: (sessionId) => void client.detachCalls.push(sessionId),
    resume({ sessionId, cwd, replayFrom, onReply }) {
      client.resumeCalls.push({ sessionId, cursor: replayFrom, cwd });
      const reply = () => {
        const meta = client.nextResumeMeta;
        const response = (meta ? { _meta: { '_mainframe.dev': meta } } : {}) as ResumeSessionResponse;
        onReply?.(response);
        return response;
      };
      if (replayFrom === undefined || !client.holdReplay) return Promise.resolve(reply());
      return new Promise((resolve, reject) => held.push({ sessionId, answer: () => resolve(reply()), refuse: reject }));
    },
    respondPermission: (id, response) => void client.respondCalls.push({ id, response }),
    respondElicitation: (id, response) => void client.elicitationCalls.push({ id, response }),

    rootSessionOf: (sessionId) => children.rootOf(sessionId),
    onSessionUpdate: update.on,
    onPermissionRequest: permission.on,
    onElicitationRequest: elicitation.on,
    onRequestCancelled: requestCancelled.on,
    onRetryStatus: retryStatus.on,
    onTranscriptCleared: transcriptCleared.on,
    onQueueState: queueState.on,
    onResync: resync.on,
    onCursor: cursor.on,
    onTurnRow: turnRow.on,
    onSnapshotRejected: snapshotRejected.on,
    onSnapshotStart: snapshotStart.on,
    onGap: gap.on,

    emitUpdate(sessionId, frame) {
      children.observe(sessionId, frame);
      update.emit(sessionId, frame);
    },
    emitPermissionRequest: permission.emit,
    emitElicitationRequest: elicitation.emit,
    emitRequestCancelled: requestCancelled.emit,
    emitRetryStatus: retryStatus.emit,
    emitTranscriptCleared: transcriptCleared.emit,
    emitQueueState: queueState.emit,
    emitResync: resync.emit,
    emitReplayComplete(sessionId) {
      update.emit(sessionId, { sessionUpdate: 'replay_complete' });
      const index = held.findIndex((entry) => entry.sessionId === sessionId);
      if (index >= 0) held.splice(index, 1)[0]!.answer();
    },
    refuseResume(sessionId) {
      const index = held.findIndex((entry) => entry.sessionId === sessionId);
      if (index >= 0) held.splice(index, 1)[0]!.refuse({ code: -32603, message: 'Internal error' });
    },
    emitCursor: cursor.emit,
    emitTurnRow: turnRow.emit,
    emitSnapshotRejected: snapshotRejected.emit,
    emitSnapshotStart: snapshotStart.emit,
    emitGap: gap.emit,
    emitReconnect() {
      connectionGeneration += 1;
      dropHeld();
      gap.emit();
    },
    bumpConnectionGenerationSilently() {
      connectionGeneration += 1;
      dropHeld();
    },
  };
  return client;
}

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

/** A compaction's complete state, as the daemon creates or restates it. */
export function compactionUpdate(compactionId: string, status: string, meta: object = {}): SessionUpdate {
  const _meta = { '_mainframe.dev': { created: true, ...meta } };
  return { sessionUpdate: 'compaction_update', compactionId, status, _meta };
}

export function userMessageUpdate(messageId: string, text: string): SessionUpdate {
  return { sessionUpdate: 'user_message', messageId, content: [{ type: 'text', text }] };
}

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
  options: {
    connected?: boolean;
    active?: boolean;
    capabilities?: MainframeCapabilities | null;
    holdReplay?: boolean;
  } = {},
): ControllerRig {
  const ws = makeFakeWs(options);
  const acpClient = makeFakeAcpClient(options);
  const ctrl = new AcpChatController(
    chatId,
    PORT,
    ws.fakeClient,
    () => acpClient,
    async () => SESSION_CWD,
  );
  if (options.active !== false) ctrl.setActive(true);
  return { ctrl, ws, acpClient };
}

/**
 * Shared fixtures for the AcpChatController / AcpSessionPlane test family.
 * NOT a `.test.ts` file — vitest's include glob only picks up `*.test.ts(x)`,
 * so this module contributes no test cases of its own.
 *
 * `vi.mock(...)` calls stay in each test file (vitest hoists them per-module,
 * so a shared mock here would not apply to the importing file) — only the
 * fixture builders and the fake ACP client/WS live here.
 */
import { vi, type Mock } from 'vitest';
import type { AppendMessage } from '@assistant-ui/react';
import type {
  Chat,
  HistoryState,
  MainframeCapabilities,
  JsonRpcRequestId,
  PromptRequest,
  PromptResponse,
  RequestPermissionResponse,
  ResumeSessionResponse,
  RevisionCursor,
  SessionUpdate,
} from '@qlan-ro/mainframe-types';
import type {
  CompactionListener,
  CursorListener,
  GateResolvedListener,
  PermissionRequestListener,
  QueueStateListener,
  ReplayCompleteListener,
  ResyncListener,
  RetryStatusListener,
  SessionUpdateListener,
  SnapshotRejectedListener,
  TranscriptClearedListener,
  TurnRowListener,
  PromptExtensions,
} from '@qlan-ro/mainframe-client-core';
import { makeFakeWs, type FakeWs } from './fake-chat-ws';
export { makeFakeWs, type FakeWs } from './fake-chat-ws';
import type { GapListener, ReplayCursor } from '../../../../lib/daemon/acp-client';
import { AcpChatController, type AcpClientHandle } from '../acp-chat-controller';

export const CHAT_ID = 'chat-abc';
export const PORT = 9999;

/** One `session/prompt` attempt, waiting until the test answers it. */
export interface FakePromptCall {
  sessionId: string;
  text: string;
  extra?: Pick<PromptRequest, '_meta'>;
  request: PromptRequest;
  /** Answers it as inserted under `messageId`. */
  insert(messageId: string): void;
  /** Answers it with a JSON-RPC error, or drops its connection with `PromptConnectionLost`. */
  refuse(error: unknown): void;
}

/** What a Mainframe daemon honors in a prompt. */
export const MAINFRAME_PROMPTS: PromptExtensions = {
  delivery: ['hold', 'steer', 'steer_only'],
  attachmentIds: true,
  command: true,
};

export interface FakeAcpClient extends AcpClientHandle {
  connected: boolean;
  readonly prompts: { extensions: PromptExtensions; start: Mock<(request: PromptRequest) => Promise<PromptResponse>> };
  readonly promptCalls: FakePromptCall[];
  readonly resumeCalls: Array<{ sessionId: string; cursor: ReplayCursor | undefined }>;
  readonly cancelCalls: string[];
  readonly respondCalls: Array<{ id: JsonRpcRequestId; response: RequestPermissionResponse }>;
  readonly detachCalls: string[];
  /** The `_meta['_mainframe.dev']` of every `resume()` reply until it is changed. */
  nextResumeMeta:
    { itemCount?: number; fullReplay?: boolean; cursor?: RevisionCursor; history?: HistoryState } | undefined;
  emitUpdate: SessionUpdateListener;
  emitPermissionRequest: PermissionRequestListener;
  emitGateResolved: GateResolvedListener;
  emitCompaction: CompactionListener;
  emitRetryStatus: RetryStatusListener;
  emitTranscriptCleared: TranscriptClearedListener;
  emitQueueState: QueueStateListener;
  emitResync: ResyncListener;
  /** Closes the oldest open replay window; `aborted` is absent on the wire for a normal close. */
  emitReplayComplete(sessionId: string, aborted?: boolean): void;
  emitCursor: CursorListener;
  emitTurnRow: TurnRowListener;
  emitSnapshotRejected: SnapshotRejectedListener;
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
  options: { capabilities?: MainframeCapabilities | null; promptExtensions?: PromptExtensions } = {},
): FakeAcpClient {
  const update = channel<Parameters<SessionUpdateListener>>();
  const permission = channel<Parameters<PermissionRequestListener>>();
  const gateResolved = channel<Parameters<GateResolvedListener>>();
  const compaction = channel<Parameters<CompactionListener>>();
  const retryStatus = channel<Parameters<RetryStatusListener>>();
  const transcriptCleared = channel<Parameters<TranscriptClearedListener>>();
  const queueState = channel<Parameters<QueueStateListener>>();
  const resync = channel<Parameters<ResyncListener>>();
  const replayComplete = channel<Parameters<ReplayCompleteListener>>();
  const cursor = channel<Parameters<CursorListener>>();
  const turnRow = channel<Parameters<TurnRowListener>>();
  const snapshotRejected = channel<Parameters<SnapshotRejectedListener>>();
  const gap = channel<Parameters<GapListener>>();
  let connectionGeneration = 0;

  const client: FakeAcpClient = {
    connected: true,
    promptCalls: [],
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
    prompts: {
      extensions: options.promptExtensions ?? MAINFRAME_PROMPTS,
      start: vi.fn((request: PromptRequest) => {
        const { sessionId, prompt, _meta } = request;
        const text = prompt.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('');
        return new Promise<PromptResponse>((resolve, reject) => {
          client.promptCalls.push({
            sessionId,
            text,
            ...(_meta && { extra: { _meta } }),
            request,
            insert: (messageId) => resolve({ messageId }),
            refuse: reject,
          });
        });
      }),
    },
    cancel: (sessionId) => void client.cancelCalls.push(sessionId),
    detach: (sessionId) => void client.detachCalls.push(sessionId),
    async resume(sessionId, _cwd, from) {
      client.resumeCalls.push({ sessionId, cursor: from });
      const meta = client.nextResumeMeta;
      return (meta ? { _meta: { '_mainframe.dev': meta } } : {}) as ResumeSessionResponse;
    },
    respondPermission: (id, response) => void client.respondCalls.push({ id, response }),

    onSessionUpdate: update.on,
    onPermissionRequest: permission.on,
    onGateResolved: gateResolved.on,
    onCompaction: compaction.on,
    onRetryStatus: retryStatus.on,
    onTranscriptCleared: transcriptCleared.on,
    onQueueState: queueState.on,
    onResync: resync.on,
    onReplayComplete: replayComplete.on,
    onCursor: cursor.on,
    onTurnRow: turnRow.on,
    onSnapshotRejected: snapshotRejected.on,
    onGap: gap.on,

    emitUpdate: update.emit,
    emitPermissionRequest: permission.emit,
    emitGateResolved: gateResolved.emit,
    emitCompaction: compaction.emit,
    emitRetryStatus: retryStatus.emit,
    emitTranscriptCleared: transcriptCleared.emit,
    emitQueueState: queueState.emit,
    emitResync: resync.emit,
    emitReplayComplete: (sessionId, aborted = false) => replayComplete.emit(sessionId, aborted),
    emitCursor: cursor.emit,
    emitTurnRow: turnRow.emit,
    emitSnapshotRejected: snapshotRejected.emit,
    emitGap: gap.emit,
    emitReconnect() {
      connectionGeneration += 1;
      gap.emit();
    },
    bumpConnectionGenerationSilently() {
      connectionGeneration += 1;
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
  options: { connected?: boolean; active?: boolean; capabilities?: MainframeCapabilities | null } = {},
): ControllerRig {
  const ws = makeFakeWs(options);
  const acpClient = makeFakeAcpClient({ capabilities: options.capabilities });
  const ctrl = new AcpChatController(chatId, PORT, ws.fakeClient, () => acpClient);
  if (options.active !== false) ctrl.setActive(true);
  return { ctrl, ws, acpClient };
}

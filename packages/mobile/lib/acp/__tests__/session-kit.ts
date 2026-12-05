/**
 * Fake client + sink for the `ChatSession` suites. Not a `*.test.ts`, so
 * vitest's include glob never collects it as a suite.
 */
import { vi } from 'vitest';
import type {
  HistoryWindow,
  JsonRpcRequestId,
  PromptResponse,
  QueuedMessageRef,
  RequestPermissionRequest,
  RevisionCursor,
  RequestPermissionResponse,
  ResumeSessionResponse,
  SessionUpdate,
} from '@qlan-ro/mainframe-types';
import type { ChatSessionClient, ChatSessionSink } from '../session';
import { ResumeDeliveryRegistry } from '../resume-delivery';
import type { ResumeObserver, ResumeDeliveryContext } from '../resume-delivery-types';
import type { MainframeCapabilities } from '@qlan-ro/mainframe-types';
import type { ReplayCursor } from '../facade-client';

type Unsubscribe = () => void;

function channel<T extends (...args: never[]) => void>() {
  const listeners = new Set<T>();
  return {
    add(listener: T): Unsubscribe {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    emit(...args: Parameters<T>): void {
      [...listeners].forEach((fn) => fn(...args));
    },
    get size(): number {
      return listeners.size;
    },
  };
}

/** `session/resume`'s reply: the daemon's snapshot size plus the full-replay flag. */
export function replayReply(itemCount: number, fullReplay?: boolean, cursor?: RevisionCursor): ResumeSessionResponse {
  const meta = { itemCount, ...(fullReplay === undefined ? {} : { fullReplay }), ...(cursor ? { cursor } : {}) };
  return { _meta: { '_mainframe.dev': meta } };
}

export class FakeSessionClient implements ChatSessionClient {
  mainframeCapabilities: MainframeCapabilities | null = null;
  connectionGeneration = 1;
  private readonly deliveries = new ResumeDeliveryRegistry();
  readonly resume = new Proxy(
    vi.fn<ChatSessionClient['resume']>(async () => replayReply(0)),
    {
      apply: (target, _receiver, args: [string, string, ReplayCursor?, ResumeObserver?, HistoryWindow?]) => {
        const record = this.deliveries.open(
          args[0],
          this.connectionGeneration,
          this.mainframeCapabilities?.replayComplete === true,
          args[3],
        );
        return target(...args)
          .then((response) => {
            this.deliveries.accept(record, response);
            return response;
          })
          .catch((error: unknown) => {
            this.deliveries.reject(record);
            throw error;
          });
      },
    },
  );
  cancelResumeOwner = (owner: object) => this.deliveries.cancelOwner(owner);
  onReplayComplete = (listener: (id: string, aborted: boolean, context?: ResumeDeliveryContext) => void) =>
    this.completions.add(listener);
  private readonly completions = channel<(id: string, aborted: boolean, context?: ResumeDeliveryContext) => void>();
  emitReplayComplete(id: string, aborted = false): void {
    const context = this.deliveries.complete(id, aborted);
    if (context) this.completions.emit(id, aborted, context);
  }
  replaceConnection(): void {
    this.connectionGeneration += 1;
    this.deliveries.changeConnection(this.connectionGeneration);
  }
  readonly prompt = vi.fn<(sessionId: string, text: string, extra?: unknown) => Promise<PromptResponse>>(
    async () => ({}),
  );
  readonly cancel = vi.fn<(sessionId: string) => void>();
  readonly detach = vi.fn<(sessionId: string) => void>((id) => this.deliveries.cancelSession(id));
  readonly historyPage = vi.fn<ChatSessionClient['historyPage']>(async () => ({}));
  readonly historySearch = vi.fn<ChatSessionClient['historySearch']>(async () => ({ total: 0, matches: [] }));
  readonly respondPermission = vi.fn<(id: JsonRpcRequestId, response: RequestPermissionResponse) => void>();

  private readonly updates =
    channel<(sessionId: string, update: SessionUpdate, context?: ResumeDeliveryContext) => void>();
  private readonly gates = channel<(id: JsonRpcRequestId, request: RequestPermissionRequest) => void>();
  private readonly gateResolutions = channel<(sessionId: string, requestId: string) => void>();
  private readonly queueStates =
    channel<(sessionId: string, refs: QueuedMessageRef[], context?: ResumeDeliveryContext) => void>();
  private readonly clears = channel<(sessionId: string) => void>();
  private readonly resyncs = channel<(sessionId: string) => void>();
  private readonly gaps = channel<() => void>();
  private readonly cursors = channel<(sessionId: string, cursor: RevisionCursor) => void>();

  onSessionUpdate = (listener: (sessionId: string, update: SessionUpdate, context?: ResumeDeliveryContext) => void) =>
    this.updates.add(listener);
  onPermissionRequest = (listener: (id: JsonRpcRequestId, request: RequestPermissionRequest) => void) =>
    this.gates.add(listener);
  onGateResolved = (listener: (sessionId: string, requestId: string) => void) => this.gateResolutions.add(listener);
  onQueueState = (listener: (sessionId: string, refs: QueuedMessageRef[], context?: ResumeDeliveryContext) => void) =>
    this.queueStates.add(listener);
  onTranscriptCleared = (listener: (sessionId: string) => void) => this.clears.add(listener);
  onResync = (listener: (sessionId: string) => void) => this.resyncs.add(listener);
  onGap = (listener: () => void) => this.gaps.add(listener);
  onCursor = (listener: (sessionId: string, cursor: RevisionCursor) => void) => this.cursors.add(listener);

  emitUpdate(sessionId: string, update: SessionUpdate): void {
    this.updates.emit(sessionId, update, this.deliveries.context(sessionId));
  }
  emitGate(id: JsonRpcRequestId, request: RequestPermissionRequest): void {
    this.gates.emit(id, request);
  }
  emitGateResolved(sessionId: string, requestId: string): void {
    this.gateResolutions.emit(sessionId, requestId);
  }
  emitQueueState(sessionId: string, refs: QueuedMessageRef[]): void {
    this.queueStates.emit(sessionId, refs, this.deliveries.context(sessionId));
    this.deliveries.queueComplete(sessionId);
  }
  emitTranscriptCleared(sessionId: string): void {
    this.clears.emit(sessionId);
  }
  emitResync(sessionId: string): void {
    this.resyncs.emit(sessionId);
  }
  emitGap(): void {
    this.gaps.emit();
  }
  emitCursor(sessionId: string, cursor: RevisionCursor): void {
    this.cursors.emit(sessionId, cursor);
  }

  get listenerCount(): number {
    return (
      this.updates.size +
      this.gates.size +
      this.gateResolutions.size +
      this.queueStates.size +
      this.clears.size +
      this.resyncs.size +
      this.gaps.size +
      this.cursors.size +
      this.completions.size
    );
  }

  /** The `replayFrom` cursor of the nth `session/resume`. */
  cursor(index: number): ReplayCursor | undefined {
    return this.resume.mock.calls[index]?.[2];
  }
}

export function fakeSink() {
  const sink = {
    setMessages: vi.fn(),
    setRunState: vi.fn(),
    setGate: vi.fn(),
    replayComplete: vi.fn(),
    setHistory: vi.fn(),
    publishTranscript: vi.fn<ChatSessionSink['publishTranscript']>(),
  };
  sink.publishTranscript.mockImplementation((publication) => {
    sink.setMessages(publication.messages);
    if (publication.runState) sink.setRunState(publication.runState);
    if (publication.historyLoaded) sink.replayComplete();
  });
  return sink;
}

export const agentMessage = (messageId: string, text: string, containerId?: string): SessionUpdate => ({
  sessionUpdate: 'agent_message',
  messageId,
  content: [{ type: 'text', text }],
  _meta: {
    '_mainframe.dev': {
      timestamp: '2026-09-01T10:00:00.000Z',
      ...(containerId ? { containerId } : {}),
    },
  },
});

export const idle = (): SessionUpdate => ({ sessionUpdate: 'state_update', state: 'idle', stopReason: 'end_turn' });
export const running = (): SessionUpdate => ({ sessionUpdate: 'state_update', state: 'running' });

export function gateRequest(sessionId = 'chat_1'): RequestPermissionRequest {
  return {
    sessionId,
    title: 'Allow Bash to run?',
    subject: { type: 'tool_call', toolCall: { toolCallId: 'toolu_01A', title: 'Bash' } },
    options: [
      { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
      { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' },
    ],
    _meta: {
      '_mainframe.dev': {
        controlRequest: {
          requestId: 'req_001',
          toolUseId: 'toolu_01A',
          toolName: 'Bash',
          input: { command: 'ls' },
          suggestions: [],
        },
      },
    },
  };
}

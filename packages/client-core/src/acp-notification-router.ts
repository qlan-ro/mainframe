import type { AcpReplayRuntime } from './acp-runtime';
import type {
  CompactionParams,
  JsonRpcNotification,
  JsonRpcRequest,
  JsonRpcRequestId,
  QueuedMessageRef,
  RequestPermissionRequest,
  RevisionCursor,
  SessionUpdate,
  UnknownSessionUpdate,
} from '@qlan-ro/mainframe-types';
import {
  CompactionParamsSchema,
  CursorParamsSchema,
  GateResolvedParamsSchema,
  HeartbeatParamsSchema,
  MAINFRAME_META_NAMESPACE,
  QueueStateParamsSchema,
  ReplayCompleteParamsSchema,
  RequestPermissionRequestSchema,
  ResyncParamsSchema,
  RetryStatusParamsSchema,
  TranscriptClearedParamsSchema,
  TurnUpdateParamsSchema,
} from '@qlan-ro/mainframe-types';
import type { TurnRowInfo } from './acp-turn-rows';
import {
  fanOutReplayBatch,
  fanOutSessionUpdate,
  fanOutTurnRows,
  parseOrWarn,
  type ParseableSchema,
  type UpdateSinks,
} from './acp-update-fanout';

export type SessionUpdateListener = (sessionId: string, update: SessionUpdate) => void;
/** A future or `_`-prefixed update type, with its raw payload. */
export type UnknownSessionUpdateListener = (sessionId: string, update: UnknownSessionUpdate) => void;
export type PermissionRequestListener = (id: JsonRpcRequestId, request: RequestPermissionRequest) => void;
export type GateResolvedListener = (sessionId: string, requestId: string) => void;
export type CompactionListener = (sessionId: string, phase: CompactionParams['phase']) => void;
/** The provider may omit the maximum attempt count. */
export type RetryStatusListener = (sessionId: string, status: { attempt: number; maxAttempts?: number }) => void;
export type TranscriptClearedListener = (sessionId: string) => void;
export type QueueStateListener = (sessionId: string, refs: QueuedMessageRef[]) => void;
export type ResyncListener = (sessionId: string) => void;
/** Closes one resume replay. An absent aborted flag is a normal close. */
export type ReplayCompleteListener = (sessionId: string, aborted: boolean) => void;
/** Advances the durable revision cursor outside a resume round trip. */
export type CursorListener = (sessionId: string, cursor: RevisionCursor) => void;
export type TurnRowListener = (sessionId: string, row: TurnRowInfo) => void;
/** A rejected snapshot must not publish. The session ID can be absent on malformed input. */
export type SnapshotRejectedListener = (sessionId: string | undefined) => void;
export type HeartbeatListener = (sequence: number) => void;

interface ListenerSignatures {
  'session/update': SessionUpdateListener;
  'session/update#unknown': UnknownSessionUpdateListener;
  'session/request_permission': PermissionRequestListener;
  '_mainframe.dev/heartbeat': HeartbeatListener;
  '_mainframe.dev/queue_state': QueueStateListener;
  '_mainframe.dev/transcript_cleared': TranscriptClearedListener;
  '_mainframe.dev/compaction': CompactionListener;
  '_mainframe.dev/retry_status': RetryStatusListener;
  '_mainframe.dev/gate_resolved': GateResolvedListener;
  '_mainframe.dev/resync': ResyncListener;
  '_mainframe.dev/replay_complete': ReplayCompleteListener;
  '_mainframe.dev/cursor': CursorListener;
  '_mainframe.dev/turn_update': TurnRowListener;
}
type ListenerMethod = keyof ListenerSignatures;
export type NotificationMethod = Exclude<ListenerMethod, 'session/request_permission' | 'session/update#unknown'>;

type AnyListener = (...args: never[]) => void;

interface NotificationEntry {
  readonly method: NotificationMethod;
  readonly schema: ParseableSchema<unknown>;
  readonly project: (parsed: never) => unknown[];
}

function defineNotification<M extends NotificationMethod, T>(
  method: M,
  schema: ParseableSchema<T>,
  project: (parsed: T) => Parameters<ListenerSignatures[M]>,
): NotificationEntry {
  return { method, schema, project };
}

const NOTIFICATIONS: readonly NotificationEntry[] = [
  defineNotification('_mainframe.dev/heartbeat', HeartbeatParamsSchema, (p) => [p.sequence]),
  defineNotification('_mainframe.dev/queue_state', QueueStateParamsSchema, (p) => [
    p.sessionId,
    p.refs as QueuedMessageRef[],
  ]),
  defineNotification('_mainframe.dev/transcript_cleared', TranscriptClearedParamsSchema, (p) => [p.sessionId]),
  defineNotification('_mainframe.dev/compaction', CompactionParamsSchema, (p) => [p.sessionId, p.phase]),
  defineNotification('_mainframe.dev/retry_status', RetryStatusParamsSchema, (p) => [
    p.sessionId,
    p.maxAttempts === undefined ? { attempt: p.attempt } : { attempt: p.attempt, maxAttempts: p.maxAttempts },
  ]),
  defineNotification('_mainframe.dev/gate_resolved', GateResolvedParamsSchema, (p) => [p.sessionId, p.requestId]),
  defineNotification('_mainframe.dev/resync', ResyncParamsSchema, (p) => [p.sessionId]),
  defineNotification('_mainframe.dev/replay_complete', ReplayCompleteParamsSchema, (p) => [
    p.sessionId,
    p.aborted === true,
  ]),
  defineNotification('_mainframe.dev/cursor', CursorParamsSchema, (p) => [
    p.sessionId,
    { epoch: p.epoch, revision: p.revision },
  ]),
  defineNotification('_mainframe.dev/turn_update', TurnUpdateParamsSchema, (p) => [
    p.sessionId,
    { turnId: p.turnId, state: p.state },
  ]),
];

const ROUTES: ReadonlyMap<string, NotificationEntry> = new Map(NOTIFICATIONS.map((entry) => [entry.method, entry]));

export const NOTIFICATION_METHODS: readonly NotificationMethod[] = NOTIFICATIONS.map((entry) => entry.method);

function warnLabel(method: string): string {
  return method.replace(`${MAINFRAME_META_NAMESPACE}/`, '');
}

const FAN_OUT = new Map<string, typeof fanOutSessionUpdate>([
  ['session/update', fanOutSessionUpdate],
  [`${MAINFRAME_META_NAMESPACE}/replay_batch`, fanOutReplayBatch],
  [`${MAINFRAME_META_NAMESPACE}/turn_rows`, fanOutTurnRows],
]);

export class AcpNotificationRouter {
  private readonly listeners = new Map<ListenerMethod, Set<AnyListener>>();
  private readonly snapshotRejected = new Set<SnapshotRejectedListener>();
  private readonly sinks: UpdateSinks = {
    update: (sessionId, update) => this.emit('session/update', sessionId, update),
    unknown: (sessionId, update) => this.emit('session/update#unknown', sessionId, update),
    turnRow: (sessionId, info) => this.emit('_mainframe.dev/turn_update', sessionId, info),
    snapshotRejected: (sessionId) => this.snapshotRejected.forEach((fn) => fn(sessionId)),
  };

  constructor(
    private readonly runtime: AcpReplayRuntime,
    onHeartbeat: HeartbeatListener,
    private readonly onRequestError: (id: JsonRpcRequestId, code: number, message: string) => void,
  ) {
    this.register('_mainframe.dev/heartbeat', onHeartbeat);
  }

  onSessionUpdate(listener: SessionUpdateListener): () => void {
    return this.register('session/update', listener);
  }

  onUnknownSessionUpdate(listener: UnknownSessionUpdateListener): () => void {
    return this.register('session/update#unknown', listener);
  }

  onPermissionRequest(listener: PermissionRequestListener): () => void {
    return this.register('session/request_permission', listener);
  }

  onGateResolved(listener: GateResolvedListener): () => void {
    return this.register('_mainframe.dev/gate_resolved', listener);
  }

  onCompaction(listener: CompactionListener): () => void {
    return this.register('_mainframe.dev/compaction', listener);
  }

  onRetryStatus(listener: RetryStatusListener): () => void {
    return this.register('_mainframe.dev/retry_status', listener);
  }

  onTranscriptCleared(listener: TranscriptClearedListener): () => void {
    return this.register('_mainframe.dev/transcript_cleared', listener);
  }

  onQueueState(listener: QueueStateListener): () => void {
    return this.register('_mainframe.dev/queue_state', listener);
  }

  onResync(listener: ResyncListener): () => void {
    return this.register('_mainframe.dev/resync', listener);
  }

  onReplayComplete(listener: ReplayCompleteListener): () => void {
    return this.register('_mainframe.dev/replay_complete', listener);
  }

  onCursor(listener: CursorListener): () => void {
    return this.register('_mainframe.dev/cursor', listener);
  }

  onTurnRow(listener: TurnRowListener): () => void {
    return this.register('_mainframe.dev/turn_update', listener);
  }

  onSnapshotRejected(listener: SnapshotRejectedListener): () => void {
    this.snapshotRejected.add(listener);
    return () => void this.snapshotRejected.delete(listener);
  }

  handleNotification(notification: JsonRpcNotification): void {
    const fanOut = FAN_OUT.get(notification.method);
    if (fanOut) {
      fanOut(notification.params, this.runtime, this.sinks);
      return;
    }
    const entry = ROUTES.get(notification.method);
    if (!entry) return;
    const parsed = parseOrWarn(entry.schema, notification.params, warnLabel(entry.method), this.runtime);
    if (parsed === undefined) return;
    // Both casts re-apply what `defineNotification` already checked: this entry's
    // parsed type feeds its own projection, which matches its listeners' arguments.
    const args = entry.project(parsed as never) as never[];
    this.listeners.get(entry.method)?.forEach((fn) => fn(...args));
  }

  /** Permission events are requests because the daemon expects an error reply if validation fails. */
  handleRequest(request: JsonRpcRequest): void {
    if (request.method !== 'session/request_permission' || request.id == null) return;
    const parsed = parseOrWarn(
      RequestPermissionRequestSchema,
      request.params,
      'session/request_permission',
      this.runtime,
    );
    if (!parsed) {
      // A schema-rejected gate must not hang the turn — an unanswered
      // request leaves the daemon waiting forever (R3.7). Reply with an
      // error so the daemon's own arm turns it into a deny.
      this.onRequestError(request.id as JsonRpcRequestId, -32602, 'invalid params for session/request_permission');
      return;
    }
    this.listeners
      .get('session/request_permission')
      ?.forEach((fn) => (fn as PermissionRequestListener)(request.id as JsonRpcRequestId, parsed));
  }

  private emit<M extends ListenerMethod>(method: M, ...args: Parameters<ListenerSignatures[M]>): void {
    this.listeners.get(method)?.forEach((fn) => (fn as (...a: unknown[]) => void)(...args));
  }

  private register<M extends ListenerMethod>(method: M, listener: ListenerSignatures[M]): () => void {
    const existing = this.listeners.get(method);
    const set = existing ?? new Set<AnyListener>();
    if (!existing) this.listeners.set(method, set);
    const erased = listener as AnyListener;
    set.add(erased);
    return () => {
      set.delete(erased);
    };
  }
}

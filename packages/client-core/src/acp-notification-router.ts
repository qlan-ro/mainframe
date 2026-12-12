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
} from '@qlan-ro/mainframe-types';
import {
  CompactionParamsSchema,
  CursorParamsSchema,
  GateResolvedParamsSchema,
  HeartbeatParamsSchema,
  MAINFRAME_META_NAMESPACE,
  QueueStateParamsSchema,
  ReplayBatchParamsSchema,
  ReplayCompleteParamsSchema,
  RequestPermissionRequestSchema,
  ResyncParamsSchema,
  RetryStatusParamsSchema,
  TranscriptClearedParamsSchema,
  TurnUpdateParamsSchema,
  UpdateSessionNotificationSchema,
} from '@qlan-ro/mainframe-types';
import { decodeReplayBatch } from './acp-replay-batch';
import { issuePaths, type SchemaIssue } from './acp-schema-issues';
import { readTurnRows, rowInfo, type TurnRowInfo } from './acp-turn-rows';

const REPLAY_BATCH_METHOD = `${MAINFRAME_META_NAMESPACE}/replay_batch`;
const TURN_ROWS_METHOD = `${MAINFRAME_META_NAMESPACE}/turn_rows`;

export type SessionUpdateListener = (sessionId: string, update: SessionUpdate) => void;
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
export type NotificationMethod = Exclude<ListenerMethod, 'session/request_permission'>;

interface ParseableSchema<T> {
  safeParse: (value: unknown) => { success: boolean; data?: T; error?: { issues: readonly SchemaIssue[] } };
}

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
  defineNotification('session/update', UpdateSessionNotificationSchema, (p) => [p.sessionId, p.update]),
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

function parseOrWarn<T>(
  schema: ParseableSchema<T>,
  value: unknown,
  label: string,
  runtime: AcpReplayRuntime,
): T | undefined {
  const result = schema.safeParse(value);
  if (!result.success || result.data === undefined) {
    runtime.warn(`[acp-client] dropped malformed ${label} at ${issuePaths(result.error?.issues)}`);
    return undefined;
  }
  return result.data;
}

export class AcpNotificationRouter {
  private readonly listeners = new Map<ListenerMethod, Set<AnyListener>>();
  private readonly snapshotRejected = new Set<SnapshotRejectedListener>();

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
    if (notification.method === REPLAY_BATCH_METHOD) {
      this.handleReplayBatch(notification.params);
      return;
    }
    if (notification.method === TURN_ROWS_METHOD) {
      this.handleTurnRows(notification.params);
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

  /** One compressed slice of a resume replay: every update inside reaches the `session/update` listeners in order, as if each had arrived as its own frame. */
  private handleReplayBatch(params: unknown): void {
    const parsed = parseOrWarn(ReplayBatchParamsSchema, params, 'replay_batch', this.runtime);
    if (parsed === undefined) return;
    const updates = decodeReplayBatch(parsed, this.runtime);
    const listeners = this.listeners.get('session/update');
    if (!updates || !listeners) return;
    for (const update of updates) {
      listeners.forEach((fn) => (fn as SessionUpdateListener)(parsed.sessionId, update));
    }
  }

  /**
   * One message of a resume snapshot as rows: each row's info, then its items,
   * as if each item had arrived as its own frame. `replace` needs no handling:
   * the snapshot's replay window stages into a store of its own from its first
   * message, and every later message appends. An unreadable message cancels
   * the session's replay instead, or `replay_complete` would publish without it.
   */
  private handleTurnRows(params: unknown): void {
    const { sessionId, rows } = readTurnRows(params, this.runtime);
    if (!rows) {
      this.snapshotRejected.forEach((fn) => fn(sessionId));
      return;
    }
    const updates = this.listeners.get('session/update');
    const infos = this.listeners.get('_mainframe.dev/turn_update');
    for (const row of rows) {
      const info = rowInfo(row);
      infos?.forEach((fn) => (fn as TurnRowListener)(sessionId, info));
      for (const update of row.items) updates?.forEach((fn) => (fn as SessionUpdateListener)(sessionId, update));
    }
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

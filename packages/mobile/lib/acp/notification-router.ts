/**
 * Dispatches one facade connection's inbound `session/update`,
 * `session/request_permission`, and `_mainframe.dev/*` notifications to
 * registered listeners. Every notification is one `NOTIFICATIONS` row plus
 * its `ListenerSignatures` entry; `handleNotification` is a table lookup.
 */
import type {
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
  RequestPermissionRequestSchema,
  ResyncParamsSchema,
  ReplayCompleteParamsSchema,
  TranscriptClearedParamsSchema,
  UpdateSessionNotificationSchema,
} from '@qlan-ro/mainframe-types';

import { decodeReplayBatch } from './replay-batch';
import type { DeliveryRouting, ResumeDeliveryContext } from './resume-delivery-types';

export type SessionUpdateListener = (sessionId: string, update: SessionUpdate, context?: ResumeDeliveryContext) => void;
export type PermissionRequestListener = (id: JsonRpcRequestId, request: RequestPermissionRequest) => void;
export type GateResolvedListener = (sessionId: string, requestId: string) => void;
export type CompactionListener = (sessionId: string, phase: 'started' | 'done') => void;
export type TranscriptClearedListener = (sessionId: string) => void;
export type QueueStateListener = (sessionId: string, refs: QueuedMessageRef[], context?: ResumeDeliveryContext) => void;
export type ResyncListener = (sessionId: string) => void;
export type ReplayCompleteListener = (sessionId: string, aborted: boolean, context?: ResumeDeliveryContext) => void;
export type CursorListener = (sessionId: string, cursor: RevisionCursor) => void;
export type HeartbeatListener = (sequence: number) => void;

interface ListenerSignatures {
  'session/update': SessionUpdateListener;
  'session/request_permission': PermissionRequestListener;
  '_mainframe.dev/heartbeat': HeartbeatListener;
  '_mainframe.dev/queue_state': QueueStateListener;
  '_mainframe.dev/transcript_cleared': TranscriptClearedListener;
  '_mainframe.dev/compaction': CompactionListener;
  '_mainframe.dev/gate_resolved': GateResolvedListener;
  '_mainframe.dev/resync': ResyncListener;
  '_mainframe.dev/replay_complete': ReplayCompleteListener;
  '_mainframe.dev/cursor': CursorListener;
}
type ListenerMethod = keyof ListenerSignatures;
/** `session/request_permission` is a request with an error reply, so it stays off the table. */
export type NotificationMethod = Exclude<ListenerMethod, 'session/request_permission'>;

interface ParseableSchema<T> {
  safeParse: (value: unknown) => { success: boolean; data?: T };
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
];

const REPLAY_BATCH_METHOD = `${MAINFRAME_META_NAMESPACE}/replay_batch`;

const ROUTES: ReadonlyMap<string, NotificationEntry> = new Map(NOTIFICATIONS.map((entry) => [entry.method, entry]));

export const NOTIFICATION_METHODS: readonly NotificationMethod[] = NOTIFICATIONS.map((entry) => entry.method);

function parseOrWarn<T>(schema: ParseableSchema<T>, value: unknown, label: string): T | undefined {
  const result = schema.safeParse(value);
  if (!result.success || result.data === undefined) {
    console.warn(`[acp] dropped malformed ${label.replace(`${MAINFRAME_META_NAMESPACE}/`, '')}`);
    return undefined;
  }
  return result.data;
}

export class AcpNotificationRouter {
  private readonly listeners = new Map<ListenerMethod, Set<AnyListener>>();

  constructor(
    onHeartbeat: HeartbeatListener,
    private readonly onRequestError: (id: JsonRpcRequestId, code: number, message: string) => void,
    private readonly delivery?: DeliveryRouting,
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

  handleNotification(notification: JsonRpcNotification): void {
    if (notification.method === REPLAY_BATCH_METHOD) {
      this.handleReplayBatch(notification.params);
      return;
    }
    const entry = ROUTES.get(notification.method);
    if (!entry) return;
    const parsed = parseOrWarn(entry.schema, notification.params, entry.method);
    if (parsed === undefined) {
      if (entry.method === '_mainframe.dev/replay_complete') this.delivery?.invalidCompletion(notification.params);
      return;
    }
    const args = entry.project(parsed as never);
    if (!this.annotate(entry.method, args)) return;
    this.listeners.get(entry.method)?.forEach((fn) => fn(...(args as never[])));
    if (entry.method === '_mainframe.dev/queue_state') this.delivery?.queueComplete(args[0] as string);
  }

  /** One compressed slice of a resume replay: each update reaches the `session/update` listeners in order, as if it had arrived as its own frame. */
  private handleReplayBatch(params: unknown): void {
    const parsed = parseOrWarn(ReplayBatchParamsSchema, params, 'replay_batch');
    const updates = parsed ? decodeReplayBatch(parsed) : undefined;
    if (!parsed || !updates) {
      const sessionId = (params as { sessionId?: unknown } | null)?.sessionId;
      if (typeof sessionId === 'string') this.delivery?.invalidReplay(sessionId);
      return;
    }
    for (const update of updates) {
      const args: unknown[] = [parsed.sessionId, update];
      if (!this.annotate('session/update', args)) continue;
      this.listeners.get('session/update')?.forEach((fn) => fn(...(args as never[])));
    }
  }

  private annotate(method: NotificationMethod, args: unknown[]): boolean {
    if (!this.delivery) return true;
    const sessionId = args[0] as string;
    if (method === '_mainframe.dev/replay_complete') {
      const context = this.delivery.complete(sessionId, args[1] as boolean);
      if (!context) return false;
      args.push(context);
    } else if (method === 'session/update' || method === '_mainframe.dev/queue_state') {
      const context = this.delivery.context(sessionId);
      if (context) args.push(context);
    }
    return true;
  }

  handleRequest(request: JsonRpcRequest): void {
    if (request.method !== 'session/request_permission' || request.id == null) return;
    const parsed = parseOrWarn(RequestPermissionRequestSchema, request.params, 'session/request_permission');
    if (!parsed) {
      // An unanswered gate leaves the daemon waiting forever — reply with an error so it denies.
      this.onRequestError(request.id, -32602, 'invalid params for session/request_permission');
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

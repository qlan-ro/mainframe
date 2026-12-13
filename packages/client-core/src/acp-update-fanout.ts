/**
 * The frames that carry `session/update`s: a live notification, a compressed replay batch and a
 * snapshot's turn rows. Each reaches the sinks as if every update had arrived as its own frame.
 */
import type { AcpReplayRuntime } from './acp-runtime';
import {
  isKnownSessionUpdate,
  ReplayBatchParamsSchema,
  UpdateSessionNotificationSchema,
  type SessionUpdate,
  type UnknownSessionUpdate,
} from '@qlan-ro/mainframe-types';
import { decodeReplayBatch } from './acp-replay-batch';
import { issuePaths, type SchemaIssue } from './acp-schema-issues';
import { readTurnRows, rowInfo, type TurnRowInfo } from './acp-turn-rows';

export interface ParseableSchema<T> {
  safeParse: (value: unknown) => { success: boolean; data?: T; error?: { issues: readonly SchemaIssue[] } };
}

export function parseOrWarn<T>(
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

export interface UpdateSinks {
  update(sessionId: string, update: SessionUpdate): void;
  unknown(sessionId: string, update: UnknownSessionUpdate): void;
  turnRow(sessionId: string, info: TurnRowInfo): void;
  snapshotRejected(sessionId: string | undefined): void;
  /** A snapshot's first message: frames before it are not part of the replay. */
  snapshotStart(sessionId: string): void;
}

/** A known update goes to `update`; a future type keeps its raw payload for `unknown`. */
export function fanOutSessionUpdate(params: unknown, runtime: AcpReplayRuntime, sinks: UpdateSinks): void {
  const parsed = parseOrWarn(UpdateSessionNotificationSchema, params, 'session/update', runtime);
  if (parsed === undefined) return;
  const { sessionId, update } = parsed;
  if (isKnownSessionUpdate(update)) sinks.update(sessionId, update);
  else sinks.unknown(sessionId, update as UnknownSessionUpdate);
}

/** One compressed slice of a resume replay, in order. */
export function fanOutReplayBatch(params: unknown, runtime: AcpReplayRuntime, sinks: UpdateSinks): void {
  const parsed = parseOrWarn(ReplayBatchParamsSchema, params, 'replay_batch', runtime);
  if (parsed === undefined) return;
  for (const update of decodeReplayBatch(parsed, runtime)?.updates ?? []) sinks.update(parsed.sessionId, update);
}

/**
 * One message of a resume snapshot as rows: each row's info, then its items. The first message
 * (`replace`) marks where the snapshot starts, so frames already in flight before it are not
 * taken as history; every later message appends. An unreadable message cancels the session's
 * replay instead, or the replay would publish without it.
 */
export function fanOutTurnRows(params: unknown, runtime: AcpReplayRuntime, sinks: UpdateSinks): void {
  const read = readTurnRows(params, runtime);
  if (!read.rows) {
    sinks.snapshotRejected(read.sessionId);
    return;
  }
  const { sessionId, rows } = read;
  if (read.replace) sinks.snapshotStart(sessionId);
  for (const row of rows) {
    sinks.turnRow(sessionId, rowInfo(row));
    for (const update of row.items) sinks.update(sessionId, update);
  }
}

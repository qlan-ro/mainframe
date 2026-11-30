/**
 * Turn rows (todo #467) as this client consumes them: a row's items are the
 * item stream's own create frames, so they go to the `session/update`
 * listeners exactly as a replay's frames do (a `continued` piece and a
 * `replace: false` message then append by themselves). What a row says beyond
 * its items (the daemon's `state`, the turn's `facts` and the window's cuts)
 * travels apart as a `TurnRowInfo`.
 */
import {
  TurnRowSchema,
  TurnRowsParamsSchema,
  type ReplayBatchParams,
  type SessionUpdate,
  type TurnRow,
  type TurnRowState,
} from '@qlan-ro/mainframe-types';
import { inflateReplayBatch } from './acp-replay-batch';
import { issuePaths } from './acp-schema-issues';

/** A row without its items; a `turn_update` carries only `turnId` and `state`. */
export interface TurnRowInfo extends Partial<Omit<TurnRow, 'items' | 'turnId' | 'state'>> {
  readonly turnId: string;
  readonly state: TurnRowState;
}

export interface SplitRows {
  readonly updates: SessionUpdate[];
  readonly infos: TurnRowInfo[];
}

/** Checks each decoded entry as a row, dropping the malformed ones; the log names the row and the failing paths, never the row's content. */
export function validateRows(raw: unknown[], count: number): TurnRow[] {
  const rows: TurnRow[] = [];
  raw.forEach((entry, index) => {
    const parsed = TurnRowSchema.safeParse(entry);
    if (parsed.success) rows.push(parsed.data);
    else console.warn(`[acp-client] dropped malformed turn row ${index} at ${issuePaths(parsed.error.issues)}`);
  });
  if (rows.length !== count)
    console.warn(`[acp-client] row batch carried ${rows.length} usable rows, expected ${count}`);
  return rows;
}

/** The rows of base64 row batches, in order; `undefined` when a batch is unusable. */
export function decodeRowBatches(batches: readonly ReplayBatchParams[], sessionId: string): TurnRow[] | undefined {
  const rows: TurnRow[] = [];
  for (const batch of batches) {
    const raw = batch.sessionId === sessionId ? inflateReplayBatch(batch) : undefined;
    const decoded = raw && validateRows(raw, batch.count);
    if (!decoded || decoded.length !== batch.count) return undefined;
    rows.push(...decoded);
  }
  return rows;
}

/**
 * One `_mainframe.dev/turn_rows` message's rows, or no `rows` when the message
 * cannot be read whole: then the snapshot is incomplete and must not publish.
 * `sessionId` is what the message named, if it named one.
 */
export function readTurnRows(
  params: unknown,
): { sessionId: string; rows: readonly TurnRow[] } | { sessionId?: string; rows?: undefined } {
  const parsed = TurnRowsParamsSchema.safeParse(params);
  if (!parsed.success) {
    console.warn(`[acp-client] dropped malformed turn_rows at ${issuePaths(parsed.error.issues)}`);
    const named = (params as { sessionId?: unknown } | null | undefined)?.sessionId;
    return typeof named === 'string' ? { sessionId: named } : {};
  }
  const { sessionId, batches, rows } = parsed.data;
  const read = batches ? decodeRowBatches(batches, sessionId) : (rows ?? []);
  return read ? { sessionId, rows: read } : { sessionId };
}

export function rowInfo({ items: _items, ...info }: TurnRow): TurnRowInfo {
  return info;
}

/** Rows → their items in order, and what each row says beside them. */
export function splitRows(rows: readonly TurnRow[]): SplitRows {
  return { updates: rows.flatMap((row) => row.items), infos: rows.map(rowInfo) };
}

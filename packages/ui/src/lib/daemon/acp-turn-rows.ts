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
  type ReplayBatchParams,
  type SessionUpdate,
  type TurnRow,
  type TurnRowState,
} from '@qlan-ro/mainframe-types';
import { inflateReplayBatch } from './acp-replay-batch';

/** A row without its items; a `turn_update` carries only `turnId` and `state`. */
export interface TurnRowInfo extends Partial<Omit<TurnRow, 'items' | 'turnId' | 'state'>> {
  readonly turnId: string;
  readonly state: TurnRowState;
}

export interface SplitRows {
  readonly updates: SessionUpdate[];
  readonly infos: TurnRowInfo[];
}

/** Checks each decoded entry as a row, dropping (and logging) the malformed ones. */
export function validateRows(raw: unknown[], count: number): TurnRow[] {
  const rows: TurnRow[] = [];
  for (const entry of raw) {
    const parsed = TurnRowSchema.safeParse(entry);
    if (parsed.success) rows.push(parsed.data);
    else console.warn('[acp-client] dropped a malformed turn row', entry);
  }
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

export function rowInfo({ items: _items, ...info }: TurnRow): TurnRowInfo {
  return info;
}

/** Rows → their items in order, and what each row says beside them. */
export function splitRows(rows: readonly TurnRow[]): SplitRows {
  return { updates: rows.flatMap((row) => row.items), infos: rows.map(rowInfo) };
}

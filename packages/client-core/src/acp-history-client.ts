import type { AcpReplayRuntime } from './acp-runtime';
import {
  HistoryAroundResultSchema,
  HistoryPageResultSchema,
  type HistoryAroundParams,
  type HistoryAroundResult,
  type HistoryTrimParams,
  SubagentHistoryExportResultSchema,
  type SubagentHistoryParams,
  type SubagentHistoryPageParams,
  HistorySearchResultSchema,
  type HistoryPageParams,
  type HistoryPageResult,
  type HistorySearchResult,
  type TurnRow,
} from '@qlan-ro/mainframe-types';
import type { RpcConnection } from './acp-rpc-connection';
import { decodeReplayBatch, validateBatchUpdates } from './acp-replay-batch';
import { decodeRowBatches, splitRows, validateRows, type TurnRowInfo } from './acp-turn-rows';

export type SubagentPageParams = SubagentHistoryPageParams;

type Batch = Parameters<typeof decodeReplayBatch>[0];

/** A history answer as this client reads it: its items as `updates`, and, when it came as turn rows, what each row says beside them. */
export type WithTurnRows<T> = T & { turnRows?: TurnRowInfo[] };

interface EncodedPage {
  updates?: unknown[];
  batches?: Batch[];
  inflatedBatches?: { count: number; updates: unknown[] }[];
  rows?: TurnRow[];
  rowBatches?: Batch[];
  rowFrames?: boolean;
  turnRows?: TurnRowInfo[];
}

/** A row answer's rows: plain, base64 batches, or batches the transport inflated from binary frames. */
function pageRows(
  page: EncodedPage,
  sessionId: string,
  what: string,
  runtime: AcpReplayRuntime,
): TurnRow[] | undefined {
  if (page.rowBatches) {
    const rows = decodeRowBatches(page.rowBatches, sessionId, runtime);
    if (!rows) throw new Error(`Invalid ${what.toLowerCase()} batch`);
    return rows;
  }
  if (page.inflatedBatches && page.rowFrames) {
    return page.inflatedBatches.flatMap((batch) => {
      const rows = validateRows(batch.updates, batch.count, runtime);
      if (!rows) throw new Error(`Invalid ${what.toLowerCase()} batch`);
      return rows;
    });
  }
  return page.rows;
}

/**
 * Folds a result's encodings into `updates`, checking them against the
 * session: base64 `batches` from an older daemon, `inflatedBatches` the
 * transport inflated from binary frames, or turn rows (todo #467), whose items
 * become `updates` and whose infos `turnRows`. Either way an unusable batch
 * fails the whole page.
 */
function decodeBatches<T extends EncodedPage>(
  page: T,
  sessionId: string,
  what: string,
  runtime: AcpReplayRuntime,
): void {
  const encodings = [page.updates, page.batches, page.inflatedBatches, page.rows, page.rowBatches];
  if (encodings.filter((value) => value !== undefined).length > 1) throw new Error(`${what} has two update encodings`);
  const rows = pageRows(page, sessionId, what, runtime);
  if (rows) {
    const { updates, infos } = splitRows(rows);
    page.updates = updates;
    page.turnRows = infos;
    return;
  }
  if (page.inflatedBatches) {
    page.updates = page.inflatedBatches.flatMap((batch) => {
      const updates = validateBatchUpdates(batch.updates, batch.count, runtime);
      if (updates.length !== batch.count) throw new Error(`Invalid ${what.toLowerCase()} batch`);
      return updates;
    });
    return;
  }
  if (!page.batches) return;
  page.updates = page.batches.flatMap((batch) => {
    const updates = decodeReplayBatch(batch, runtime);
    if (!updates || updates.length !== batch.count || batch.sessionId !== sessionId) {
      throw new Error(`Invalid ${what.toLowerCase()} batch`);
    }
    return updates;
  });
}

/** `_mainframe.dev/history_around`: a snapshot window around one item; it never moves the history floor. */
export async function requestHistoryAround(
  connection: RpcConnection,
  params: HistoryAroundParams,
): Promise<WithTurnRows<HistoryAroundResult>> {
  let result: WithTurnRows<HistoryAroundResult> | undefined;
  await connection.sendRequest('_mainframe.dev/history_around', params, (raw) => {
    result = HistoryAroundResultSchema.parse(raw);
    decodeBatches(result, params.sessionId, 'History window', connection.runtime);
  });
  return result!;
}

/** `_mainframe.dev/history_trim`: the daemon raises this connection's history floor to the new page's start. */
export async function requestHistoryTrim(
  connection: RpcConnection,
  params: HistoryTrimParams,
): Promise<HistoryPageResult> {
  return HistoryPageResultSchema.parse(await connection.sendRequest('_mainframe.dev/history_trim', params));
}

export function requestHistoryPage(
  connection: RpcConnection,
  params: HistoryPageParams | SubagentPageParams,
  apply: (page: WithTurnRows<HistoryPageResult>) => void,
): Promise<unknown> {
  const method = 'agentId' in params ? '_mainframe.dev/subagent_history_page' : '_mainframe.dev/history_page';
  return connection.sendRequest(method, params, (raw) => {
    const page: WithTurnRows<HistoryPageResult> = HistoryPageResultSchema.parse(raw);
    decodeBatches(page, params.sessionId, 'History page', connection.runtime);
    apply(page);
  });
}

export async function requestHistorySearch(
  connection: RpcConnection,
  sessionId: string,
  query: string,
): Promise<HistorySearchResult> {
  return HistorySearchResultSchema.parse(
    await connection.sendRequest('_mainframe.dev/history_search', { sessionId, query }),
  );
}

export async function requestSubagentExport(connection: RpcConnection, params: SubagentHistoryParams) {
  return SubagentHistoryExportResultSchema.parse(
    await connection.sendRequest('_mainframe.dev/subagent_history_export', params),
  ).markdown;
}

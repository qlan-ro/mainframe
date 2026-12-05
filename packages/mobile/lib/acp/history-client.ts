import {
  HistoryPageResultSchema,
  HistorySearchResultSchema,
  type HistoryPageParams,
  type HistoryPageResult,
  type HistorySearchResult,
  type SessionUpdate,
} from '@qlan-ro/mainframe-types';
import type { RpcConnection } from './rpc-connection';
import { decodeReplayBatch } from './replay-batch';

/** A page in the shape the transcript applies: updates already inflated, in transcript order. */
export type HistoryPage = Omit<HistoryPageResult, 'updates' | 'batches'> & { updates: SessionUpdate[] };

/**
 * `_mainframe.dev/history_page`. `apply` runs inside the reply handler, so a
 * page is applied before the next socket frame is dispatched. A page that
 * carries two encodings or an undecodable batch rejects whole.
 */
export function requestHistoryPage(
  connection: RpcConnection,
  params: HistoryPageParams,
  apply: (page: HistoryPage) => void,
): Promise<unknown> {
  return connection.sendRequest('_mainframe.dev/history_page', params, (raw) => {
    const page = HistoryPageResultSchema.parse(raw);
    if (page.updates && page.batches) throw new Error('History page has two update encodings');
    let updates = page.updates ?? [];
    if (page.batches) {
      updates = page.batches.flatMap((batch) => {
        const decoded = decodeReplayBatch(batch);
        if (!decoded || decoded.length !== batch.count || batch.sessionId !== params.sessionId) {
          throw new Error('Invalid history page batch');
        }
        return decoded;
      });
    }
    const { batches: _batches, updates: _updates, ...rest } = page;
    apply({ ...rest, updates });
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

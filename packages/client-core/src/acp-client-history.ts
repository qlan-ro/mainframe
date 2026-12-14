/** The daemon's history extensions on the live facade connection: pages, trims, windows, search and subagent exports. */
import type {
  HistoryAroundParams,
  HistoryPageParams,
  HistoryPageResult,
  HistoryTrimParams,
} from '@qlan-ro/mainframe-types';
import {
  requestHistoryAround,
  requestHistoryPage,
  requestHistorySearch,
  requestHistoryTrim,
  requestSubagentExport,
  type SubagentPageParams,
} from './acp-history-client';
import type { RpcConnection } from './acp-rpc-connection';

export abstract class AcpHistoryRequests {
  protected abstract requireConnection(): RpcConnection;
  historyPage(params: HistoryPageParams, apply: (page: HistoryPageResult) => void): Promise<unknown> {
    return requestHistoryPage(this.requireConnection(), params, apply);
  }
  historyTrim(params: HistoryTrimParams) {
    return requestHistoryTrim(this.requireConnection(), params);
  }
  historyAround(params: HistoryAroundParams) {
    return requestHistoryAround(this.requireConnection(), params);
  }
  subagentHistoryPage(params: SubagentPageParams, apply: (page: HistoryPageResult) => void) {
    return requestHistoryPage(this.requireConnection(), params, apply);
  }
  historySearch(sessionId: string, query: string) {
    return requestHistorySearch(this.requireConnection(), sessionId, query);
  }
  subagentHistoryExport(sessionId: string, agentId: string, workflowRunId?: string) {
    return requestSubagentExport(this.requireConnection(), { sessionId, agentId, workflowRunId });
  }
}

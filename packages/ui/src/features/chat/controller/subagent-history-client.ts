import type { HistoryAroundResult, HistoryPageResult } from '@qlan-ro/mainframe-types';
import type { AcpClientHandle } from './acp-chat-controller';

export class SubagentHistoryClient {
  constructor(
    private readonly resolveClient: () => Promise<AcpClientHandle | null>,
    private readonly sessionId: () => string,
  ) {}

  private async connect() {
    const client = await this.resolveClient();
    if (!client) throw new Error('Sub-agent history is unavailable');
    await client.ensureConnected();
    return client;
  }

  /** `workflowRunId` names the Claude workflow run `agentId` belongs to. */
  async export(agentId: string, workflowRunId?: string) {
    const client = await this.connect();
    if (!client.subagentHistoryExport) throw new Error('Sub-agent export is unavailable');
    return client.subagentHistoryExport(this.sessionId(), agentId, workflowRunId);
  }

  /**
   * The item `itemId` names (an item or tool-use id), its ancestors and its descendants (a
   * sub-agent's steps). A snapshot: it never touches the chat's history floor. Null when the daemon
   * cannot return the steps with it, so the caller falls back.
   */
  async around(itemId: string): Promise<HistoryAroundResult | null> {
    const client = await this.connect();
    const caps = client.mainframeCapabilities;
    if (caps?.historyAround !== true || caps.historyAroundDescendants !== true || !client.historyAround) return null;
    return client.historyAround({
      sessionId: this.sessionId(),
      itemId,
      before: 0,
      after: 0,
      includeDescendants: true,
    });
  }

  async page(agentId: string, before?: string, untilItemId?: string, workflowRunId?: string) {
    const client = await this.connect();
    const request = client.subagentHistoryPage?.bind(client);
    if (!request) throw new Error('Sub-agent history is unavailable');
    const params = {
      sessionId: this.sessionId(),
      agentId,
      before,
      untilItemId,
      ...(workflowRunId && { workflowRunId }),
    };
    return new Promise<HistoryPageResult>((resolve, reject) => {
      void request(params, resolve).catch(reject);
    });
  }
}

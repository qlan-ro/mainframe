import type { AutomationInteractionSummary, AutomationRunSummary, AutomationSummary } from '../contract';

export interface AutomationRowVm {
  id: string;
  name: string;
  projectId: string | null;
  nextRunAt?: number;
  status: 'needs-you' | 'failed' | 'running' | 'scheduled' | 'idle' | 'disabled';
  active?: AutomationRunSummary;
  agentId?: string;
}

function derive(
  definition: AutomationSummary,
  runs: AutomationRunSummary[],
  pending: Set<string>,
  agents: Record<string, string>,
): AutomationRowVm {
  const { id, name, projectId, nextRunAt, enabled } = definition;
  const own = runs.filter((r) => r.automationId === id).sort((a, b) => b.startedAt - a.startedAt);
  const live = own.filter((r) => r.status === 'waiting' || r.status === 'running');
  const asking = live.find((r) => pending.has(r.id) || Object.values(agents).includes(r.id));
  const agentId = asking && Object.keys(agents).find((key) => agents[key] === asking.id);
  const last = own.find((r) => r.status === 'succeeded' || r.status === 'failed');
  const status = asking
    ? 'needs-you'
    : live.length
      ? 'running'
      : !enabled
        ? 'disabled'
        : last?.status === 'failed'
          ? 'failed'
          : nextRunAt != null
            ? 'scheduled'
            : 'idle';
  return { id, name, projectId, nextRunAt, status, active: asking ?? live[0], agentId };
}
const rank = { 'needs-you': 0, failed: 1, running: 2, scheduled: 3, idle: 4, disabled: 5 };
export function deriveAutomationRows(
  definitions: AutomationSummary[],
  runs: AutomationRunSummary[],
  interactions: AutomationInteractionSummary[],
  agents: Record<string, string>,
) {
  const pending = new Set(interactions.filter((i) => i.status === 'pending').map((i) => i.runId));
  return definitions
    .map((d) => derive(d, runs, pending, agents))
    .sort((a, b) => rank[a.status] - rank[b.status] || (a.status === 'scheduled' ? a.nextRunAt! - b.nextRunAt! : 0));
}

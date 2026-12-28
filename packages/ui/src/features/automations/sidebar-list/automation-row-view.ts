import type {
  AutomationInteractionSummary,
  AutomationRunSummary,
  AutomationSummary,
  AutomationTrigger,
} from '../contract';

export interface AutomationRowVm {
  id: string;
  name: string;
  projectId: string | null;
  nextRunAt?: number;
  /** What starts it. The first one, when there are several. */
  trigger?: AutomationTrigger;
  status: 'needs-you' | 'failed' | 'running' | 'scheduled' | 'idle' | 'disabled';
  active?: AutomationRunSummary;
  agentId?: string;
}

/** Runs that wait for the person: those with a question of their own, and those whose agent session asks. */
export interface Asking {
  questions: Set<string>;
  /** The run of each agent session that asks, by chat id. */
  agents: Record<string, string>;
}

export const pendingRuns = (interactions: AutomationInteractionSummary[]) =>
  new Set(interactions.filter((i) => i.status === 'pending').map((i) => i.runId));

/** What a run waits for, or `null` when it is over or works on its own. */
export function askOf(run: AutomationRunSummary, { questions, agents }: Asking): { agentId?: string } | null {
  if (!isLive(run)) return null;
  const agentId = Object.keys(agents).find((chatId) => agents[chatId] === run.id);
  return agentId || questions.has(run.id) ? { agentId } : null;
}

export const isLive = ({ status }: AutomationRunSummary) => status === 'waiting' || status === 'running';

function derive(definition: AutomationSummary, runs: AutomationRunSummary[], waiting: Asking): AutomationRowVm {
  const { id, name, projectId, nextRunAt, enabled } = definition;
  const own = runs.filter((r) => r.automationId === id).sort((a, b) => b.startedAt - a.startedAt);
  const live = own.filter(isLive);
  const asking = live.find((r) => askOf(r, waiting));
  const agentId = asking && askOf(asking, waiting)?.agentId;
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
  return {
    id,
    name,
    projectId,
    nextRunAt,
    trigger: definition.definition.triggers[0],
    status,
    active: asking ?? live[0],
    agentId,
  };
}
const rank = { 'needs-you': 0, failed: 1, running: 2, scheduled: 3, idle: 4, disabled: 5 };
export function deriveAutomationRows(
  definitions: AutomationSummary[],
  runs: AutomationRunSummary[],
  interactions: AutomationInteractionSummary[],
  agents: Record<string, string>,
) {
  const waiting = { questions: pendingRuns(interactions), agents };
  return definitions
    .map((d) => derive(d, runs, waiting))
    .sort((a, b) => rank[a.status] - rank[b.status] || (a.status === 'scheduled' ? a.nextRunAt! - b.nextRunAt! : 0));
}

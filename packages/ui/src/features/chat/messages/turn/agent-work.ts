import {
  agentStanding,
  callFacts,
  ownTasks,
  type AgentStanding,
  type AgentTasks,
} from '@/features/workspace-chat/agent-status';
import { settledStatus } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-status';
import type { ToolPart, ToolStatus } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { agentOutcome, type AgentOutcome } from './agent-outcome';
import type { RowStatus } from './tool-icons';

export interface AgentWorld {
  /** The chat's session runs. */
  readonly runs: boolean;
  /** The daemon's task list of the chat. */
  readonly tasks: AgentTasks;
  /** The list is the latest over a connection that still stands. */
  readonly live: boolean;
  /** The CLI its session runs on. */
  readonly adapterId?: string;
  /** Calls of parts that can't be going, where no turn around them says so (a delegated task's own chat). */
  readonly over?: ReadonlySet<string>;
}

export interface AgentWork {
  readonly standing: AgentStanding | null;
  readonly status: RowStatus;
  readonly outcome: AgentOutcome;
}

const isUnsettled = (status: RowStatus) => status === 'running' || status === 'awaiting-approval';

/**
 * What the tab says, else how the call itself ended, if it says. Only the tab's
 * evidence makes it run, wait or stop.
 */
export function agentWork(own: ToolStatus, standing: AgentStanding | null): AgentWork {
  if (standing?.status === 'needs-you')
    return { standing, status: own === 'awaiting-approval' ? own : 'needs-you', outcome: 'going' };
  if (standing) return { standing, status: standing.status, outcome: agentOutcome(standing.status) };
  // Not known to run any more, nor to have ended: what it wrote is no answer yet.
  if (isUnsettled(own)) return { standing, status: 'unknown', outcome: 'unknown' };
  return { standing, status: own, outcome: agentOutcome(own) };
}

/** How a call stands in the chat it is in. `partLive`: what holds it can be going. */
export function readAgentWork(
  part: ToolPart,
  pending: ReadonlySet<string>,
  partLive: boolean,
  { runs, tasks, live }: AgentWorld,
): AgentWork {
  const facts = callFacts({ part, messageId: '' }, pending);
  const own = ownTasks(tasks, part.toolCallId);
  const standing = agentStanding({ facts, tasks: own, goes: runs && partLive, live });
  const historical = facts.historical?.status;
  if (standing || !historical) return agentWork(settledStatus(part, pending, partLive), standing);
  const status = historical === 'completed' ? 'success' : historical;
  return { standing, status, outcome: agentOutcome(status) };
}

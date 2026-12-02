/**
 * Which agent an `agent` tab shows. A sub-agent is its tool call. A Claude workflow's agent
 * (R13) is its run's task id, the run's key in the chat's runs, and its index, which the CLI
 * numbers uniquely within a run and which every snapshot carries, before its agent id exists.
 */
import type { RunTab } from './run-pane';

export interface WorkflowAgentTab {
  taskId: string;
  agentIndex: number;
}

/** One agent, open once: the same workflow agent, or the same sub-agent call. */
export function sameAgentTab(a: Pick<RunTab, 'toolCallId' | 'workflowAgent'>, b: typeof a): boolean {
  if (a.workflowAgent || b.workflowAgent) {
    return (
      a.workflowAgent?.taskId === b.workflowAgent?.taskId && a.workflowAgent?.agentIndex === b.workflowAgent?.agentIndex
    );
  }
  return a.toolCallId === b.toolCallId;
}

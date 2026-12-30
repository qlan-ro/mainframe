/**
 * Opening a Claude workflow's agent in the workspace Agent tab (R13, W8). The tab
 * is keyed by the run and the agent's index (`agent-tab-identity`), so two agents
 * of one run, even with the same label, open two tabs, and opening one again
 * brings its tab to the front.
 */
import { useLayoutStore } from '@/store/layout';
import type { RunTab } from '@/store/run-pane';
import { addTab, type OpenOptions } from './conversation-tabs';
import { focusTabBody } from './tab-focus';

export interface WorkflowAgentTarget {
  /** The chat whose run it is. */
  chatId: string;
  /** The run's task id, its key in the chat's runs. */
  taskId: string;
  agentIndex: number;
  title: string;
}

export function workflowAgentTab({ chatId, taskId, agentIndex, title }: WorkflowAgentTarget): RunTab {
  return {
    id: `workflow-agent-${taskId}-${agentIndex}`,
    kind: 'agent',
    mode: 'preview',
    title,
    chatId,
    workflowAgent: { taskId, agentIndex },
  };
}

/** Show a workflow agent's work beside the session. */
export function openWorkflowAgentTab(target: WorkflowAgentTarget, { focus }: OpenOptions = {}): void {
  const tab = workflowAgentTab(target);
  const opener = focus ? document.activeElement : null;
  addTab(tab, useLayoutStore.getState().activeSessionId);
  if (focus) focusTabBody(tab.id, opener);
}

/** A workflow's agents in the workspace Agent tab (R13): one tab per agent, found again on reopen, kept through session switches and reloads. */
import { beforeEach, describe, expect, it } from 'vitest';
import { useLayoutStore } from '@/store/layout';
import { restoreConversations, takeConversations } from '@/store/conversation-tabs-persist';
import { openSubagentTab } from '../conversation-tabs';
import { openWorkflowAgentTab } from '../workflow-agent-tabs';

const tabs = () => useLayoutStore.getState().run?.panes.flatMap((p) => p.tabs) ?? [];
const front = () => useLayoutStore.getState().run?.panes[0]?.active;
const reviewer = (agentIndex: number, taskId = 'task-1') => ({ chatId: 'main', taskId, agentIndex, title: 'reviewer' });

beforeEach(() => {
  useLayoutStore.setState({
    layout: { top: ['chat'], topFlex: {} },
    run: null,
    sessions: new Map(),
    activeSessionId: 'main',
  });
});

describe('openWorkflowAgentTab', () => {
  it('opens two agents of one run with the same label as two tabs', () => {
    openWorkflowAgentTab(reviewer(0));
    openWorkflowAgentTab(reviewer(1));
    expect(tabs().map((t) => [t.id, t.title, t.workflowAgent])).toEqual([
      ['workflow-agent-task-1-0', 'reviewer', { taskId: 'task-1', agentIndex: 0 }],
      ['workflow-agent-task-1-1', 'reviewer', { taskId: 'task-1', agentIndex: 1 }],
    ]);
    expect(useLayoutStore.getState().layout.top).toEqual(['chat', 'workspace']);
  });

  it('brings the open tab to the front when the agent is opened again', () => {
    openWorkflowAgentTab(reviewer(0));
    openWorkflowAgentTab(reviewer(1));
    openWorkflowAgentTab(reviewer(0));
    expect(tabs()).toHaveLength(2);
    expect(front()).toBe('workflow-agent-task-1-0');
  });

  it('keeps the same index of another run, and a sub-agent tab, apart', () => {
    openWorkflowAgentTab(reviewer(0));
    openWorkflowAgentTab(reviewer(0, 'task-2'));
    openSubagentTab({ chatId: 'main', toolCallId: 'call-1', title: 'reviewer' });
    openWorkflowAgentTab(reviewer(0));
    expect(tabs().map((t) => t.id)).toEqual(['workflow-agent-task-1-0', 'workflow-agent-task-2-0', 'agent-call-1']);
    expect(front()).toBe('workflow-agent-task-1-0');
  });

  it('stays with its session through a switch and back', () => {
    openWorkflowAgentTab(reviewer(0));
    useLayoutStore.getState().setActiveSession('other');
    expect(tabs()).toEqual([]);
    useLayoutStore.getState().setActiveSession('main');
    expect(tabs().map((t) => t.id)).toEqual(['workflow-agent-task-1-0']);
  });

  it('comes back after a reload with what finds its agent', () => {
    openWorkflowAgentTab(reviewer(1));
    const stored = JSON.parse(JSON.stringify(takeConversations(useLayoutStore.getState().run)));
    const restored = restoreConversations(null, stored);
    expect(restored?.panes[0]?.tabs).toMatchObject([
      {
        id: 'workflow-agent-task-1-1',
        kind: 'agent',
        title: 'reviewer',
        chatId: 'main',
        workflowAgent: { taskId: 'task-1', agentIndex: 1 },
      },
    ]);
  });
});

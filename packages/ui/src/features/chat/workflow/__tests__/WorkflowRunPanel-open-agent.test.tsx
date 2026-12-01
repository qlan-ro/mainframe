/** WorkflowRunPanel's open-in-workspace action on each agent row (R13). */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ClaudeWorkflowAgent, ClaudeWorkflowRun } from '@qlan-ro/mainframe-types';
import { WorkflowRunPanel } from '../WorkflowRunPanel';

const agent = (overrides: Partial<ClaudeWorkflowAgent> = {}): ClaudeWorkflowAgent => ({
  agentId: 'agent-1',
  index: 0,
  phaseIndex: 0,
  label: 'reviewer',
  state: 'done',
  tokens: 100,
  toolCalls: 2,
  durationMs: 5_000,
  ...overrides,
});

const run = (overrides: Partial<ClaudeWorkflowRun> = {}): ClaudeWorkflowRun => ({
  taskId: 'task-1',
  runId: 'run_1',
  workflowName: 'deploy',
  status: 'running',
  source: 'snapshot',
  totalTokens: 0,
  durationMs: 0,
  phases: [],
  agents: [],
  ...overrides,
});

const phase = () => ({ index: 0, title: 'Review' });

describe('opening an agent in the workspace (R13)', () => {
  it('opens each agent of a finished run on its own, when the panel can', async () => {
    const opened: string[] = [];
    const finished = run({
      status: 'completed',
      phases: [phase()],
      agents: [agent(), agent({ agentId: 'agent-2', index: 1 })],
    });
    const view = render(<WorkflowRunPanel run={finished} onOpenAgent={(a) => opened.push(a.agentId)} />);
    await userEvent.click(screen.getByTestId('chat-workflow-phase-toggle-0'));
    await userEvent.click(screen.getByTestId('chat-workflow-agent-open-agent-2'));
    expect(opened).toEqual(['agent-2']);
    expect(screen.getAllByRole('button', { name: 'Open reviewer in the workspace' })).toHaveLength(2);
    view.rerender(<WorkflowRunPanel run={finished} />);
    expect(screen.queryByRole('button', { name: 'Open reviewer in the workspace' })).toBeNull();
  });
});

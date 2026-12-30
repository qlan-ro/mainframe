/** The run detail panel over the pure view models (`workflow-view-models.test.ts`). */
import { expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ClaudeWorkflowRun } from '@qlan-ro/mainframe-types';
import { WorkflowRunPanel } from '../WorkflowRunPanel';
import { agent, phases, run } from './workflow-fixtures';

const renderRun = (overrides: Partial<ClaudeWorkflowRun>) => render(<WorkflowRunPanel run={run(overrides)} />);
const get = (name: string) => screen.getByTestId(`chat-workflow-${name}`);
const query = (name: string) => screen.queryByTestId(`chat-workflow-${name}`);
const statuses = (element: HTMLElement) =>
  [...element.querySelectorAll('[data-status]')].map((pip) => pip.getAttribute('data-status'));

it('heads a finished run with its name, status, phase count and totals, and sums a phase as agent time', () => {
  renderRun({
    status: 'completed',
    totalTokens: 500,
    durationMs: 90_000,
    phases: phases('Plan', 'Build'),
    agents: [agent({ durationMs: 60_000 }), agent({ agentId: 'agent-2', index: 1, durationMs: 120_000 })],
  });
  expect(get('panel-run_1')).toHaveTextContent('deploy');
  expect(get('status-pill')).toHaveTextContent('Completed');
  expect(get('panel-run_1')).toHaveTextContent('All phases complete');
  expect(get('panel-run_1')).toHaveTextContent('1/2 · 500 tok · 1m');
  expect(get('phase-toggle-0')).toHaveTextContent('3m 0s agent time');
});

it('charts every phase, lists the ones reached and queues the rest in one row', () => {
  renderRun({
    phases: phases('Plan', 'Build', 'Review', 'QA'),
    agents: [agent(), agent({ agentId: 'agent-2', phaseIndex: 1, state: 'progress' })],
  });
  expect(get('panel-run_1')).toHaveTextContent('Build · 1 running');
  expect(statuses(get('rail'))).toEqual(['done', 'running', 'pending', 'pending']);
  expect(get('phase-0')).toHaveTextContent('Plan');
  expect(get('phase-1')).toHaveTextContent('Build');
  expect(query('phase-2')).not.toBeInTheDocument();
  expect(query('phase-3')).not.toBeInTheDocument();
  expect(get('upnext')).toHaveTextContent('Up next · Review, QA2');
});

it('opens failed and running phases on their agents, keeping a result note behind its row and extras in a hint', async () => {
  const user = userEvent.setup();
  renderRun({
    phases: phases('Plan', 'Build'),
    agents: [
      agent({ agentId: 'broken', state: 'error', error: 'workflow script exited 1' }),
      agent({
        agentId: 'busy',
        phaseIndex: 1,
        label: 'planner',
        state: 'progress',
        tokens: 300,
        durationMs: 12_000,
        model: 'claude-opus-4',
        attempt: 2,
        toolCalls: 7,
      }),
      agent({ agentId: 'finished', phaseIndex: 1, resultPreview: 'Reviewed 3 files, no issues found' }),
    ],
  });
  expect(get('agent-broken')).toHaveAttribute('data-state', 'error');
  expect(['broken', 'busy', 'finished'].map((id) => statuses(get(`agent-${id}`)))).toEqual([
    ['failed'],
    ['running'],
    ['done'],
  ]);
  expect(get('agent-note-broken').textContent).toBe('workflow script exited 1');

  expect(query('agent-note-finished')).not.toBeInTheDocument();
  await user.click(get('agent-toggle-finished'));
  expect(get('agent-note-finished').textContent).toBe('Reviewed 3 files, no issues found');

  expect(get('agent-busy').textContent).toBe('planner300 · 12s');
  // The hint wraps the header — a note-less row disables the button it holds.
  await user.hover(get('agent-toggle-busy').parentElement!);
  expect(await screen.findByRole('tooltip')).toHaveTextContent('claude-opus-4 · attempt 2 · 7 tool calls');
});

it.each([
  ['stopped', 'stopped', expect.stringContaining('1 agent was still running in the last snapshot, 10s before')],
  ['completed', 'ended', undefined],
  ['failed', 'ended', undefined],
] as const)('a %s run shows an unfinished agent as last observed before it %s', async (status, ending, banner) => {
  renderRun({
    status,
    terminalAt: 200_000,
    phases: phases('Review'),
    agents: [agent({ state: 'progress', lastProgressAt: 190_000 }), agent({ agentId: 'agent-2', index: 1 })],
  });
  expect(query('stale-banner-run_1')?.textContent).toEqual(banner);
  expect(query('agent-agent-1')).not.toBeInTheDocument();

  await userEvent.click(get('phase-toggle-0'));
  expect(get('agent-agent-1')).toHaveAttribute('data-state', 'unknown');
  expect(get('agent-note-agent-1').textContent).toBe(`Last observed 10s before the run ${ending}`);
  expect(statuses(get('agent-agent-1'))).toEqual(['unknown']);
  expect(get('agent-agent-1').querySelector('[class*="animate-pulse"]')).toBeNull();
});

it('opens one agent of a finished run in the workspace, when the panel can', async () => {
  const opened: string[] = [];
  const finished = run({
    status: 'completed',
    phases: phases('Review'),
    agents: [agent(), agent({ agentId: 'agent-2', index: 1 })],
  });
  const view = render(<WorkflowRunPanel run={finished} onOpenAgent={(a) => opened.push(a.agentId)} />);
  await userEvent.click(get('phase-toggle-0'));
  await userEvent.click(get('agent-open-agent-2'));
  expect(opened).toEqual(['agent-2']);
  expect(screen.getAllByRole('button', { name: 'Open reviewer in the workspace' })).toHaveLength(2);
  view.rerender(<WorkflowRunPanel run={finished} />);
  expect(screen.queryByRole('button', { name: 'Open reviewer in the workspace' })).toBeNull();
});

it('shows a run with nothing in it: its id when the details are gone, its status when it has yet to start', () => {
  const view = renderRun({ status: 'unavailable' });
  expect(get('panel-run_1')).toHaveTextContent('This run was interrupted, and its steps were not saved.');
  expect(get('panel-run_1')).toHaveTextContent('run_1');
  view.rerender(<WorkflowRunPanel run={run()} />);
  expect(get('status-pill')).toHaveTextContent('Running');
  expect(screen.queryByTestId(/^chat-workflow-(phase|agent|upnext)/)).not.toBeInTheDocument();
});

/**
 * The `Workflow`/`RunWorkflow` call's row. Mocked seam: `../use-workflow-run` — the
 * fixture run is supplied directly rather than routed through chat state.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ClaudeWorkflowRun } from '@qlan-ro/mainframe-types';

let __run: ClaudeWorkflowRun | undefined;

vi.mock('../use-workflow-run', () => ({
  useWorkflowRun: () => __run,
}));

vi.mock('../../tools/chat-tool-context', () => ({ useChatId: () => undefined }));
vi.mock('../../messages/turn/turn-context', async (original) => ({
  ...(await original<object>()),
  useTurnSelector: (_select: unknown, fallback: unknown) => (typeof fallback === 'boolean' ? false : fallback),
}));

import { TranscriptScopeProvider } from '../../messages/turn/transcript-scope';
import { WorkflowRow } from '../WorkflowRow';
import type { ToolPart } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { OpenAgentPage } from '../../agent-pages';
import { agent, phases, run } from './workflow-fixtures';

let rows = 0;
interface RowProps {
  result?: unknown;
  isError?: boolean;
  turnKey?: string;
  live?: boolean;
}
function Row({ result, isError, turnKey, live = true }: RowProps) {
  const part = {
    type: 'tool-call',
    toolName: 'Workflow',
    toolCallId: 'tc-wf-1',
    argsText: '',
    args: {},
    isError,
    status: { type: 'complete' },
    ...(result === undefined ? { providerMetadata: { mainframe: { acpStatus: 'in_progress' } } } : { result }),
  } as unknown as ToolPart;
  return (
    <TranscriptScopeProvider
      value={{ rootThreadId: 'r', chatId: 'c1', ancestors: [], pendingToolIds: new Set(), live }}
    >
      <WorkflowRow unit={{ key: `row-${++rows}`, messageId: 'm', index: 0, part }} part={part} turnKey={turnKey} />
    </TranscriptScopeProvider>
  );
}
const launched = JSON.stringify({
  status: 'async_launched',
  taskId: 'task-1',
  runId: 'run_1',
  workflowName: 'deploy',
});
const launcher = (id: string) => screen.getByTestId(`chat-workflow-launcher-${id}`);
const glyphWord = (id: string) => launcher(id).querySelector('.sr-only')!.textContent;

beforeEach(() => {
  __run = undefined;
});

it('sums up its run without unfolding it, and opens the run panel when pressed', async () => {
  __run = run({
    status: 'completed',
    totalTokens: 500,
    durationMs: 90_000,
    phases: phases('Plan'),
    agents: [agent()],
  });
  render(<Row result={launched} />);
  expect(launcher('run_1')).toHaveTextContent('deploy');
  expect(launcher('run_1')).toHaveTextContent('1 agent · 500 tok · 1m');
  expect(launcher('run_1')).toHaveAttribute('data-activity-id', 'tc-wf-1');
  expect(screen.queryByTestId('chat-workflow-phase-0')).not.toBeInTheDocument();

  await userEvent.click(launcher('open-run_1'));
  expect(screen.getByTestId('chat-workflow-panel-run_1')).toBeInTheDocument();
  expect(screen.getByTestId('chat-workflow-phase-0')).toBeInTheDocument();
});

it.each<[name: string, run: Partial<ClaudeWorkflowRun> | undefined, row: RowProps, word: string]>([
  ['a completed run', { status: 'completed', agents: [agent()] }, {}, 'Done:'],
  // A run with failed agents still completed; its receipt counts them.
  ['a completed run with a failed agent', { status: 'completed', agents: [agent({ state: 'error' })] }, {}, 'Done:'],
  ['a failed run', { status: 'failed' }, {}, 'Failed:'],
  ['a running run', { status: 'running' }, {}, 'Running:'],
  ['a stopped run', { status: 'stopped' }, {}, 'Stopped:'],
  ['a paused run', { status: 'paused' }, {}, 'Stopped:'],
  ['an unavailable run', { status: 'unavailable' }, {}, 'No result recorded:'],
  ['a run the chat no longer holds', undefined, {}, 'No result recorded:'],
  ['a running run in a live turn', { status: 'running' }, { turnKey: 't', live: true }, 'Running:'],
  ['a running run its ended turn left', { status: 'running' }, { turnKey: 't', live: false }, 'No result recorded:'],
])('says where %s stands', (_name, overrides, props, word) => {
  __run = overrides && run(overrides);
  render(<Row result={launched} {...props} />);
  expect(glyphWord('run_1')).toBe(word);
});

it('renders at once while the call is in flight', () => {
  render(<Row />);
  expect(launcher('tc-wf-1')).toHaveTextContent('Starting workflow');
  expect(glyphWord('tc-wf-1')).toBe('Running:');
});

it('shows why a launch failed, with no run to open', () => {
  render(<Row result={JSON.stringify({ error: 'workflow script not found' })} />);
  expect(launcher('tc-wf-1')).toHaveTextContent('workflow script not found');
  expect(glyphWord('tc-wf-1')).toBe('Failed:');
  expect(screen.queryByTestId(/^chat-workflow-launcher-open-/)).toBeNull();
});

it('opens a launch that failed in prose on what it said', async () => {
  render(<Row result="Permission to use Workflow was denied" isError />);
  const row = launcher('tc-wf-1');
  expect(row.querySelector('[data-slot=trace-line]')).toHaveAttribute('data-status', 'error');
  expect(row.querySelector('[data-slot=trace-title]')).toHaveTextContent('Failed to start Workflow');
  await userEvent.click(launcher('tc-wf-1-toggle'));
  expect(row).toHaveTextContent('Permission to use Workflow was denied');
});

it('opens an agent of the run as a page on the phone', async () => {
  __run = run({ status: 'running', phases: phases('Plan'), agents: [agent({ label: 'Read the notes' })] });
  const open = vi.fn();
  render(
    <OpenAgentPage value={open}>
      <Row result={launched} />
    </OpenAgentPage>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Open the run of deploy' }));
  await userEvent.click(await screen.findByRole('button', { name: /^Open Read the notes/ }));
  expect(open).toHaveBeenCalledWith(expect.objectContaining({ taskId: 'task-1', title: 'Read the notes' }));
  expect(screen.getByRole('button', { name: /^Open Read the notes/ })).toBeVisible();
});

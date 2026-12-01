/**
 * WorkflowAgentTabBody — what the Agent tab reads and believes: nothing while hidden, a run
 * that says it runs only while the daemon holds its task, and a lookup that failed told apart
 * from a run that is gone.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ClaudeWorkflowAgent, ClaudeWorkflowAgentFiles, ClaudeWorkflowRun } from '@qlan-ro/mainframe-types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';

const { world, api } = vi.hoisted(() => ({
  world: { runs: {} as Record<string, ClaudeWorkflowRun>, tasks: {} as Record<string, unknown> },
  api: {
    files: vi.fn(async (..._args: unknown[]): Promise<ClaudeWorkflowAgentFiles> => ({ files: 'saved', started: true })),
    runs: vi.fn(async (..._args: unknown[]): Promise<ClaudeWorkflowRun[]> => []),
  },
}));

vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({
  useDaemonPort: () => 31415,
  useKnownDaemonPort: () => 31415,
}));
vi.mock('@/features/sessions/runtime/use-chat-controller', () => ({ useChatController: () => ({}) }));
vi.mock('../use-conversation-thread', () => ({ useKeepAttached: () => undefined }));
vi.mock('../OwnFiles', () => ({ OwnFiles: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('@/features/chat/runtime/use-chat-thread-runtime', () => ({
  useControllerState: () => ({
    runState: { type: 'idle' },
    chatConfig: { adapterId: 'claude' },
    workflowRuns: world.runs,
    backgroundTasks: world.tasks,
  }),
}));
vi.mock('@/lib/api/chats', () => ({
  getWorkflowAgentFiles: (...args: unknown[]) => api.files(...args),
  getChatWorkflowRuns: (...args: unknown[]) => api.runs(...args),
}));
vi.mock('@/features/chat/messages/turn/HistoricalAgentSteps', () => ({
  HistoricalAgentSteps: (props: Record<string, unknown>) => (
    <div data-testid="steps" data-outcome={String(props.outcome)} />
  ),
}));

import { WorkflowAgentTabBody } from '../WorkflowAgentTabBody';

const agent = (patch: Partial<ClaudeWorkflowAgent> = {}): ClaudeWorkflowAgent => ({
  agentId: 'aaa111',
  index: 0,
  phaseIndex: 0,
  label: 'reviewer',
  state: 'progress',
  tokens: 0,
  toolCalls: 1,
  durationMs: 1_000,
  ...patch,
});

/** A run as the CLI's saved record left it: running, with this agent mid-work. */
const record = (patch: Partial<ClaudeWorkflowRun> = {}): ClaudeWorkflowRun => ({
  taskId: 'task-1',
  runId: 'wf_run-1',
  workflowName: 'review',
  status: 'running',
  source: 'record',
  totalTokens: 0,
  durationMs: 0,
  phases: [],
  agents: [agent()],
  ...patch,
});

const LIVE_TASK = { id: 'task-1', kind: 'workflow', description: 'review', startedAt: 0 };
const KEY = 'task-1-0';

const body = (active = true) => (
  <TooltipProvider>
    <WorkflowAgentTabBody tabId="tab" chatId="chat-1" taskId="task-1" agentIndex={0} title="reviewer" active={active} />
  </TooltipProvider>
);

async function show(active = true) {
  const view = render(body(active));
  await act(async () => undefined);
  return view;
}

const status = () => screen.queryByTestId(`workspace-agent-status-${KEY}`);
const note = () => screen.queryByTestId(`workspace-agent-history-${KEY}`)?.textContent ?? null;

beforeEach(() => {
  world.runs = {};
  world.tasks = {};
  api.files.mockReset().mockResolvedValue({ files: 'saved', started: true, prompt: 'Review the change' });
  api.runs.mockReset().mockResolvedValue([]);
});

describe('a tab that first mounts hidden', () => {
  it('reads no files until it shows, then once, and not again on a later show with nothing new', async () => {
    world.runs = { 'task-1': record({ source: 'snapshot' }) };
    world.tasks = { 'task-1': LIVE_TASK };
    const view = await show(false);
    expect(api.files).not.toHaveBeenCalled();
    view.rerender(body(true));
    await act(async () => undefined);
    expect(api.files).toHaveBeenCalledTimes(1);
    view.rerender(body(false));
    view.rerender(body(true));
    await act(async () => undefined);
    expect(api.files).toHaveBeenCalledTimes(1);
  });

  it('reads no files when its run lookup lands while it is hidden', async () => {
    api.runs.mockResolvedValue([record({ status: 'completed', agents: [agent({ state: 'done' })] })]);
    const view = await show(false);
    expect(api.runs).toHaveBeenCalledTimes(1);
    expect(api.files).not.toHaveBeenCalled();
    view.rerender(body(true));
    await act(async () => undefined);
    expect(api.files).toHaveBeenCalledTimes(1);
  });
});

describe('a run its saved record left running', () => {
  it('is not shown running when the daemon holds no task for it', async () => {
    world.runs = { 'task-1': record() };
    await show();
    expect(status()).toBeNull();
    expect(screen.getByTestId('steps')).toHaveAttribute('data-outcome', 'unknown');
    expect(note()).toBe('The run ended before this agent finished. No result recorded.');
  });

  it('is not shown running when only the chat’s runs lookup has it', async () => {
    api.runs.mockResolvedValue([record()]);
    await show();
    expect(status()).toBeNull();
    expect(note()).toBe('The run ended before this agent finished. No result recorded.');
  });

  it('is shown running while the daemon holds its task', async () => {
    world.runs = { 'task-1': record() };
    world.tasks = { 'task-1': LIVE_TASK };
    await show();
    expect(status()).toHaveTextContent('running');
    expect(screen.getByTestId('steps')).toHaveAttribute('data-outcome', 'going');
    expect(note()).toBeNull();
  });
});

describe('after a reload or a session switch', () => {
  it('reads the chat’s runs when the chat has not got the run yet', async () => {
    api.runs.mockResolvedValue([record({ status: 'completed', agents: [agent({ state: 'done' })] })]);
    await show();
    expect(api.runs).toHaveBeenCalledWith(31415, 'chat-1');
    expect(screen.getByTestId('steps')).toBeInTheDocument();
  });

  it('says so when the chat’s runs lack the run', async () => {
    await show();
    expect(screen.getByRole('status')).toHaveTextContent('This workflow run is no longer in the chat’s history.');
    expect(screen.queryByTestId(`workspace-agent-run-retry-${KEY}`)).toBeNull();
  });

  it('offers Retry, not a missing run, when the lookup fails', async () => {
    api.runs.mockRejectedValueOnce(new Error('offline'));
    await show();
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load this workflow run.');
    expect(screen.queryByText('This workflow run is no longer in the chat’s history.')).toBeNull();
    api.runs.mockResolvedValue([record({ status: 'completed', agents: [agent({ state: 'done' })] })]);
    fireEvent.click(screen.getByTestId(`workspace-agent-run-retry-${KEY}`));
    await act(async () => undefined);
    expect(api.runs).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('steps')).toBeInTheDocument();
  });
});

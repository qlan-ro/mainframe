/**
 * WorkflowAgentTabBody — a Claude workflow's agent in its Agent tab (R13, W8): its prompt,
 * its steps from its own transcript and its result, live while it runs, and plain words
 * where its history is partial or missing.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ClaudeWorkflowAgent, ClaudeWorkflowAgentFiles, ClaudeWorkflowRun } from '@qlan-ro/mainframe-types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';

const { world, api } = vi.hoisted(() => ({
  world: { runs: {} as Record<string, ClaudeWorkflowRun> },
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
  }),
}));
vi.mock('@/lib/api/chats', () => ({
  getWorkflowAgentFiles: (...args: unknown[]) => api.files(...args),
  getChatWorkflowRuns: (...args: unknown[]) => api.runs(...args),
}));
vi.mock('@/features/chat/messages/turn/HistoricalAgentSteps', () => ({
  HistoricalAgentSteps: (props: Record<string, unknown>) => (
    <div
      data-testid="steps"
      data-run={String(props.workflowRunId)}
      data-agent={String(props.nativeAgentId)}
      data-live={String(props.liveKey)}
      data-outcome={String(props.outcome)}
    />
  ),
}));

import { WorkflowAgentTabBody } from '../WorkflowAgentTabBody';

const agent = (patch: Partial<ClaudeWorkflowAgent> = {}): ClaudeWorkflowAgent => ({
  agentId: 'aaa111',
  index: 0,
  phaseIndex: 0,
  label: 'reviewer',
  state: 'progress',
  model: 'opus',
  tokens: 0,
  toolCalls: 1,
  durationMs: 1_000,
  promptPreview: 'Review…',
  ...patch,
});

const run = (patch: Partial<ClaudeWorkflowRun> = {}): ClaudeWorkflowRun => ({
  taskId: 'task-1',
  runId: 'wf_run-1',
  workflowName: 'review',
  status: 'running',
  source: 'snapshot',
  totalTokens: 0,
  durationMs: 0,
  phases: [],
  agents: [agent(), agent({ agentId: 'bbb222', index: 1 })],
  ...patch,
});

const body = (agentIndex = 0, active = true) => (
  <TooltipProvider>
    <WorkflowAgentTabBody
      tabId="tab"
      chatId="chat-1"
      taskId="task-1"
      agentIndex={agentIndex}
      title="reviewer"
      active={active}
    />
  </TooltipProvider>
);

async function show(agentIndex = 0, active = true) {
  const view = render(body(agentIndex, active));
  await act(async () => undefined);
  return view;
}

const KEY = 'task-1-0';
const note = () => screen.queryByTestId(`workspace-agent-history-${KEY}`)?.textContent ?? null;

beforeEach(() => {
  world.runs = { 'task-1': run() };
  api.files.mockReset().mockResolvedValue({ files: 'saved', started: true, prompt: 'Review the change' });
  api.runs.mockReset().mockResolvedValue([]);
});

describe('a live agent', () => {
  it('shows its title, kind, running status, prompt and steps, and no Stop', async () => {
    await show();
    const header = screen.getByTestId(`workspace-agent-header-${KEY}`);
    expect(header).toHaveTextContent('reviewer');
    expect(header).toHaveTextContent('Workflow agent · review · opus');
    expect(screen.getByTestId(`workspace-agent-status-${KEY}`)).toHaveTextContent('running');
    expect(screen.getByTestId(`workspace-agent-brief-${KEY}`)).toHaveTextContent('Review the change');
    const steps = screen.getByTestId('steps');
    expect(steps).toHaveAttribute('data-run', 'wf_run-1');
    expect(steps).toHaveAttribute('data-agent', 'aaa111');
    expect(steps).toHaveAttribute('data-outcome', 'going');
    expect(screen.queryByRole('button', { name: /stop/i })).toBeNull();
    expect(api.files).toHaveBeenCalledWith(31415, 'chat-1', 'wf_run-1', 'aaa111');
  });

  it('reads again as the agent works while in front, and not while hidden', async () => {
    const view = await show();
    const live = screen.getByTestId('steps').getAttribute('data-live');
    world.runs = { 'task-1': run({ agents: [agent({ toolCalls: 2, lastProgressAt: 5 })] }) };
    view.rerender(body());
    await act(async () => undefined);
    expect(api.files).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('steps').getAttribute('data-live')).not.toBe(live);

    view.rerender(body(0, false));
    world.runs = { 'task-1': run({ agents: [agent({ toolCalls: 3, lastProgressAt: 9 })] }) };
    view.rerender(body(0, false));
    await act(async () => undefined);
    expect(api.files).toHaveBeenCalledTimes(2);
    view.rerender(body(0, true));
    await act(async () => undefined);
    expect(api.files).toHaveBeenCalledTimes(3);
  });

  it('reads nothing when the agent’s id arrives while its tab is hidden, and reads once it shows', async () => {
    world.runs = { 'task-1': run({ agents: [agent({ agentId: '', state: 'start' })] }) };
    const view = await show();
    view.rerender(body(0, false));
    world.runs = { 'task-1': run() };
    view.rerender(body(0, false));
    await act(async () => undefined);
    expect(api.files).not.toHaveBeenCalled();
    expect(screen.queryByTestId('steps')).toBeNull();
    view.rerender(body(0, true));
    await act(async () => undefined);
    expect(api.files).toHaveBeenCalledWith(31415, 'chat-1', 'wf_run-1', 'aaa111');
    expect(screen.getByTestId('steps')).toHaveAttribute('data-agent', 'aaa111');
  });

  it('keeps a hidden tab on the attempt it showed until it shows again', async () => {
    const view = await show();
    view.rerender(body(0, false));
    world.runs = { 'task-1': run({ agents: [agent({ agentId: 'retry22', attempt: 2 })] }) };
    view.rerender(body(0, false));
    await act(async () => undefined);
    expect(api.files).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('steps')).toHaveAttribute('data-agent', 'aaa111');
    view.rerender(body(0, true));
    await act(async () => undefined);
    expect(api.files).toHaveBeenLastCalledWith(31415, 'chat-1', 'wf_run-1', 'retry22');
    expect(screen.getByTestId('steps')).toHaveAttribute('data-agent', 'retry22');
  });

  it('waits for a transcript that is not written yet', async () => {
    api.files.mockResolvedValue({ files: 'agentFileMissing', started: false });
    await show();
    expect(note()).toBe('Waiting for this agent’s transcript…');
    expect(screen.queryByTestId('steps')).toBeNull();
    expect(screen.getByTestId(`workspace-agent-brief-${KEY}`)).toHaveTextContent('Review…');
  });

  it('opens a second agent with the same label on its own transcript', async () => {
    await show(1);
    expect(screen.getByTestId('steps')).toHaveAttribute('data-agent', 'bbb222');
    expect(api.files).toHaveBeenCalledWith(31415, 'chat-1', 'wf_run-1', 'bbb222');
  });
});

describe('a finished agent', () => {
  it('shows the journal’s result and no status label', async () => {
    world.runs = { 'task-1': run({ status: 'completed', agents: [agent({ state: 'done' })] }) };
    api.files.mockResolvedValue({ files: 'saved', started: true, prompt: 'Review', result: 'Ship it.' });
    await show();
    expect(screen.queryByTestId(`workspace-agent-status-${KEY}`)).toBeNull();
    expect(screen.getByTestId(`workspace-agent-result-${KEY}`)).toHaveTextContent('Ship it.');
    expect(screen.getByTestId('steps')).toHaveAttribute('data-outcome', 'done');
    expect(note()).toBeNull();
  });

  it.each([
    ['agentFileMissing', 'This agent’s transcript wasn’t saved.'],
    [
      'runFilesMissing',
      'No agent transcripts were saved for this run. Runs from older Claude Code versions don’t have them.',
    ],
  ] as const)('says plainly when its files are %s', async (files, words) => {
    world.runs = { 'task-1': run({ status: 'completed', agents: [agent({ state: 'done', resultPreview: 'Short' })] }) };
    api.files.mockResolvedValue({ files, started: false });
    await show();
    expect(note()).toBe(words);
    expect(screen.queryByTestId('steps')).toBeNull();
    expect(screen.getByTestId(`workspace-agent-result-${KEY}`)).toHaveTextContent('Result (preview)Short');
  });

  it('says when the run’s record is unavailable, without asking for files', async () => {
    world.runs = { 'task-1': run({ status: 'unavailable', runId: undefined, agents: [agent({ state: 'unknown' })] }) };
    await show();
    expect(note()).toBe('This run’s record is unavailable, so its agents’ transcripts can’t be found.');
    expect(api.files).not.toHaveBeenCalled();
  });

  it('keeps the steps of an agent cut off mid-run and says it recorded no result', async () => {
    world.runs = { 'task-1': run({ status: 'stopped', agents: [agent({ state: 'progress' })] }) };
    await show();
    expect(screen.getByTestId('steps')).toHaveAttribute('data-outcome', 'unknown');
    expect(note()).toBe('The run ended before this agent finished. No result recorded.');
    expect(screen.queryByTestId(`workspace-agent-status-${KEY}`)).toBeNull();
  });

  it('offers Retry when the daemon does not answer', async () => {
    api.files.mockRejectedValueOnce(new Error('offline'));
    await show();
    fireEvent.click(screen.getByTestId(`workspace-agent-retry-${KEY}`));
    await act(async () => undefined);
    expect(api.files).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('steps')).toBeInTheDocument();
  });
});

describe('after a reload or a session switch', () => {
  it('reads the chat’s runs when the chat has not got the run yet', async () => {
    world.runs = {};
    api.runs.mockResolvedValue([run({ status: 'completed', agents: [agent({ state: 'done' })] })]);
    await show();
    expect(api.runs).toHaveBeenCalledWith(31415, 'chat-1');
    expect(screen.getByTestId('steps')).toBeInTheDocument();
  });

  it('says so when the run is gone', async () => {
    world.runs = {};
    await show();
    expect(screen.getByRole('status')).toHaveTextContent('This workflow run is no longer in the chat’s history.');
  });
});

/**
 * WorkflowAgentTabBody — a Claude workflow's agent in its Agent tab (R13, W8): its prompt,
 * its steps from its own transcript and its result, live while it runs, and plain words
 * where its history is partial or missing.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ClaudeWorkflowAgent, ClaudeWorkflowAgentFiles, ClaudeWorkflowRun } from '@qlan-ro/mainframe-types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { TurnFixture } from '@/features/chat/messages/turn/__tests__/fixtures';

const { world, api } = vi.hoisted(() => ({
  world: { runs: {} as Record<string, ClaudeWorkflowRun>, tasks: {} as Record<string, unknown> },
  api: {
    files: vi.fn<(...args: unknown[]) => Promise<ClaudeWorkflowAgentFiles>>(),
    runs: vi.fn<(...args: unknown[]) => Promise<ClaudeWorkflowRun[]>>(),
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
  HistoricalAgentSteps: ({ workflowRunId, nativeAgentId, liveKey, outcome }: Record<string, string>) => (
    <div data-testid="steps" data-live={liveKey}>{`${workflowRunId} ${nativeAgentId} ${outcome}`}</div>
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
const done = run({ status: 'completed', agents: [agent({ state: 'done' })] });
const holds = (held: ClaudeWorkflowRun) => void (world.runs = { 'task-1': held });

const body = (agentIndex = 0, active = true) => (
  <TooltipProvider>
    <TurnFixture rootId="agent-tab" messages={[]}>
      <WorkflowAgentTabBody
        tabId="tab"
        chatId="chat-1"
        taskId="task-1"
        agentIndex={agentIndex}
        title="reviewer"
        active={active}
      />
    </TurnFixture>
  </TooltipProvider>
);
const settle = () => act(async () => undefined);
async function show(agentIndex = 0, active = true) {
  const view = render(body(agentIndex, active));
  await settle();
  const redraw = async (shown: boolean) => {
    view.rerender(body(agentIndex, shown));
    await settle();
  };
  return { redraw };
}

const text = (part: string) => screen.queryByTestId(`workspace-agent-${part}-task-1-0`)?.textContent ?? null;
const steps = () => screen.queryByTestId('steps')?.textContent ?? null;

beforeEach(() => {
  holds(run());
  world.tasks = { 'task-1': { id: 'task-1', kind: 'workflow', description: 'review', startedAt: 0 } };
  api.files.mockReset().mockResolvedValue({ files: 'saved', started: true, prompt: 'Review the change' });
  api.runs.mockReset().mockResolvedValue([]);
});

it('shows a live agent’s title, kind, prompt and steps, says it loads until they are read, and has no Stop', async () => {
  render(body());
  expect(screen.getByRole('status')).toHaveTextContent('Loading the workflow agent…');
  expect([text('history'), text('brief'), steps()]).toEqual([null, 'Review…', null]);
  await settle();
  expect(screen.queryByRole('status')).toBeNull();
  expect(text('footer')).toBe('Workflow agent·review·Opus·read-onlyrunning');
  expect(text('brief')).toBe('Review the change');
  expect(steps()).toBe('wf_run-1 aaa111 going');
  expect(screen.queryByRole('button', { name: /stop/i })).toBeNull();
  expect(api.files).toHaveBeenCalledExactlyOnceWith(31415, 'chat-1', 'wf_run-1', 'aaa111');
});

it('offers Quote for words selected in what the agent was asked', async () => {
  await show();
  window.getSelection()!.selectAllChildren(screen.getByText('Review the change'));
  fireEvent.mouseUp(document.body);
  expect(await screen.findByRole('button', { name: 'Quote' })).toBeVisible();
});

it('opens a second agent with the same label on its own transcript', async () => {
  await show(1);
  expect(steps()).toBe('wf_run-1 bbb222 going');
  expect(api.files).toHaveBeenCalledExactlyOnceWith(31415, 'chat-1', 'wf_run-1', 'bbb222');
});

const WAITING = 'Waiting for this agent’s transcript…';
const UNSAVED = 'This agent’s transcript wasn’t saved.';
const OLD = 'No agent transcripts were saved for this run. Runs from older Claude Code versions don’t have them.';
const UNAVAILABLE = 'This run’s record is unavailable, so its agents’ transcripts can’t be found.';
const CUT_OFF = 'The run ended before this agent finished. No result recorded.';

type Files = Partial<ClaudeWorkflowAgentFiles>;
type Agent = Partial<ClaudeWorkflowAgent>;
type Shown = [status: string | null, outcome: string | null, note: string | null, result: string | null];
const [saved, missing, none]: [Files, Files, Files] = [{}, { files: 'agentFileMissing' }, { files: 'runFilesMissing' }];
const JSON_RESULT = '{\n  "verdict": "ship"\n}';

describe.each<[ClaudeWorkflowRun['status'], [Agent, Files, Shown][]]>([
  [
    'running',
    [
      // A live agent's preview is no result yet.
      [{ state: 'progress', resultPreview: 'Partial' }, saved, ['running', 'going', null, null]],
      [{ state: 'start' }, missing, ['running', null, WAITING, null]],
      [{ state: 'start', agentId: '' }, saved, ['running', null, WAITING, null]],
      // Another agent keeps the run going, not this one.
      [{ state: 'done' }, { ...missing, result: 'ok' }, ['done in 1 s', null, UNSAVED, 'ok']],
      [{ state: 'error', error: '**Boom**' }, missing, ['failed', null, UNSAVED, '**Boom**']],
      [{ state: 'done' }, saved, ['done in 1 s', 'done', null, null]],
    ],
  ],
  [
    'paused',
    [
      [{ state: 'progress' }, saved, [null, 'unknown', null, null]],
      [{ state: 'progress' }, missing, [null, null, WAITING, null]],
    ],
  ],
  [
    'completed',
    [
      [{ state: 'progress' }, saved, [null, 'unknown', CUT_OFF, null]],
      [{ state: 'progress' }, { result: 'Late.' }, [null, 'unknown', null, 'Late.']],
      [{ state: 'error' }, saved, ['failed', 'failed', null, null]],
      [{ state: 'done' }, { result: '**Ship** it.' }, ['done in 1 s', 'done', null, 'Ship it.']],
      [{ state: 'done' }, { result: { verdict: 'ship' } }, ['done in 1 s', 'done', null, JSON_RESULT]],
      [{ state: 'done', resultPreview: 'Short' }, missing, ['done in 1 s', null, UNSAVED, 'Short']],
      [{ state: 'done', resultPreview: 'Short' }, none, ['done in 1 s', null, OLD, 'Short']],
    ],
  ],
  ['stopped', [[{ state: 'unknown' }, saved, [null, 'unknown', CUT_OFF, null]]]],
  ['unavailable', [[{ state: 'unknown' }, none, [null, null, UNAVAILABLE, null]]]],
])('of a run that is %s', (status, cases) => {
  it.each(cases)('an agent %j with files %j', async (patch, files, shown) => {
    holds(run({ status, agents: [agent(patch)] }));
    api.files.mockResolvedValue({ files: 'saved', started: true, ...files });
    await show();
    const outcome = steps()?.split(' ').pop() ?? null;
    expect([text('status'), outcome, text('history'), text('result')]).toEqual(shown);
  });
});

it('says a run with no id has no record to find its files by, without asking for them', async () => {
  holds({ ...done, runId: undefined });
  await show();
  expect([steps(), text('history')]).toEqual([null, UNAVAILABLE]);
  expect(api.files).not.toHaveBeenCalled();
});

it('reads again as the agent works, or is tried again, while in front, and keeps what it showed while hidden', async () => {
  holds(run({ agents: [agent({ agentId: '', state: 'start' })] }));
  const { redraw } = await show(0, false);
  holds(run());
  await redraw(false);
  expect(api.files).not.toHaveBeenCalled();
  expect(steps()).toBeNull();
  await redraw(true);
  expect(steps()).toBe('wf_run-1 aaa111 going');
  const live = screen.getByTestId('steps').dataset.live;
  await redraw(false);
  await redraw(true);
  expect(api.files).toHaveBeenCalledTimes(1);

  holds(run({ agents: [agent({ toolCalls: 2, lastProgressAt: 5 })] }));
  await redraw(true);
  expect(api.files).toHaveBeenCalledTimes(2);
  expect(screen.getByTestId('steps').dataset.live).not.toBe(live);

  await redraw(false);
  holds(run({ agents: [agent({ agentId: 'retry22', attempt: 2 })] }));
  await redraw(false);
  expect(api.files).toHaveBeenCalledTimes(2);
  expect(steps()).toBe('wf_run-1 aaa111 going');
  await redraw(true);
  expect(api.files).toHaveBeenLastCalledWith(31415, 'chat-1', 'wf_run-1', 'retry22');
  expect(steps()).toBe('wf_run-1 retry22 going');
});

it('offers Retry when the daemon does not answer', async () => {
  api.files.mockRejectedValueOnce(new Error('offline'));
  await show();
  expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t load this agent');
  fireEvent.click(screen.getByTestId('workspace-agent-retry-task-1-0'));
  await settle();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(steps()).toBe('wf_run-1 aaa111 going');
});

it.each(['in the chat', 'among the chat’s saved runs'])(
  'does not believe a run left running %s that has no task',
  async (place) => {
    world.runs = {};
    if (place === 'in the chat') holds(run());
    else api.runs.mockResolvedValue([run({ taskId: 'another', runId: 'wf_run-2' }), run()]);
    world.tasks = {};
    await show();
    expect([text('status'), steps(), text('history')]).toEqual([null, 'wf_run-1 aaa111 unknown', CUT_OFF]);
  },
);

it('looks up a run the chat has not got, reads no files of it while hidden, and tells a failure from a run that is gone', async () => {
  world.runs = {};
  api.runs.mockRejectedValueOnce(new Error('offline'));
  const { redraw } = await show(0, false);
  expect(api.runs).toHaveBeenCalledExactlyOnceWith(31415, 'chat-1');
  expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t load this workflow run');
  expect(screen.queryByRole('status')).toBeNull();

  const retry = () => fireEvent.click(screen.getByTestId('workspace-agent-run-retry-task-1-0'));
  api.runs.mockResolvedValue([done]);
  retry();
  await settle();
  expect(api.runs).toHaveBeenCalledTimes(2);
  expect(api.files).not.toHaveBeenCalled();
  await redraw(true);
  expect(steps()).toBe('wf_run-1 aaa111 done');
});

it('says so when the chat’s runs lack the run', async () => {
  world.runs = {};
  await show();
  expect(screen.getByRole('status')).toHaveTextContent('This workflow run is no longer in the session’s history');
  expect(screen.queryByRole('alert')).toBeNull();
});

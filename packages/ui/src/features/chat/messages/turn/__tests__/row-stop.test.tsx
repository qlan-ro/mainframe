/** Stop in an agent's and a delegated task's row (T1c): for what its tab and the panel can stop, and that only. */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BackgroundTask } from '@qlan-ro/mainframe-types';
import { buildChatExtras } from '../../../runtime/chat-extras';
import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { AcpChatController } from '../../../controller/acp-chat-controller';
import { cancelDelegatedTask, listBackgroundTasks, stopBackgroundTask } from '@/lib/api/background-tasks';
import { useUiPrefs } from '@/store/ui-prefs';
import { WORK_STOP_CONFIRM_MS } from '@qlan-ro/mainframe-client-core';
import { childOf, connectTaskStops, type TaskStopConnection } from '@/features/session-panel/__tests__/task-stop-kit';
import { TurnFixture, assistant, running, text, tool, user } from './fixtures';

const { sessions, toast } = vi.hoisted(() => ({
  sessions: { items: [] as unknown[] },
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('@/lib/toast', () => ({ mfToast: toast }));
vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn(),
  readBackgroundTaskOutput: vi.fn(),
  stopBackgroundTask: vi.fn(),
  cancelDelegatedTask: vi.fn(),
}));
vi.mock('@/lib/daemon/acp-clients', () => import('@/features/session-panel/__tests__/task-stop-kit'));
vi.mock('../../../orchestration/TaskChatSteps', () => ({ TaskChatSteps: () => null, RunningTaskPreview: () => null }));
vi.mock('../../../orchestration/use-session-items', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useSessionItems: () => sessions.items,
}));

let roots = 0;
let facade: TaskStopConnection;
const CHAT = 'chat-fixture';
/** A request outlives its row, so each test stops tasks of its own. */
const bg = () => `bg-${roots}`;
const taskId = () => `t-${roots}`;

const agent = (over: object = {}) =>
  tool({
    toolCallId: 'agent',
    toolName: 'Task',
    args: { subagent_type: 'reviewer', description: 'Review the diff', prompt: 'Look' },
    result: 'Async agent launched successfully.',
    ...over,
  });
const listed = (over: Partial<BackgroundTask> = {}) =>
  ({ id: bg(), kind: 'agent', toolUseId: 'agent', status: 'running', startedAt: 1, ...over }) as BackgroundTask;

interface Scene {
  parts?: ReturnType<typeof tool>[];
  adapterId?: string;
  tasks?: Partial<BackgroundTask>[];
  pending?: string[];
  events?: object;
  /** How the chat's connection shows the agents: by their children (the default), as marked calls, or not at all. */
  announced?: 'children' | 'calls' | 'withdrawn' | 'nothing';
}
function scene({ parts = [agent()], adapterId = 'claude', pending, events }: Scene) {
  const state = createChatThreadState('chat-fixture');
  const extras = buildChatExtras({} as AcpChatController, 31415, {
    ...state,
    backgroundTasks: events ?? { bg: { id: 'bg', kind: 'agent', description: 'x', startedAt: 1 } },
    chatConfig: adapterId ? { adapterId } : null,
  } as typeof state);
  const messages = [user('Hi'), assistant([...parts, text('Started')], 'm')];
  return <TurnFixture rootId={`stop-${roots}`} messages={messages} extras={extras} pending={pending} />;
}
function announce({ announced = 'children', tasks = [{}] }: Scene) {
  if (announced === 'calls') return tasks.map(listed).forEach((task) => facade.task(CHAT, task.id, 'agent'));
  if (announced === 'nothing') return;
  for (const call of ['agent', 'other']) facade.agent(CHAT, call);
  if (announced === 'withdrawn')
    facade.update(CHAT, { sessionUpdate: 'subagent_update', sessionId: childOf(CHAT, 'agent'), capabilities: null });
}
async function show(given: Scene = {}) {
  vi.mocked(listBackgroundTasks).mockResolvedValue((given.tasks ?? [{}]).map(listed));
  announce(given);
  const view = render(scene(given));
  await act(async () => new Promise((resolve) => setTimeout(resolve)));
  return view;
}
/** A delegated task's row, its chat in the session list as `status` says. */
function showTask(status: string | undefined, custom: object = {}, delegation: object = {}) {
  const task = { taskId: taskId(), role: 'review', status, ...delegation };
  const all = { adapterId: 'codex', parentChatId: 'chat-fixture', delegation: task, hasPending: false, ...custom };
  sessions.items = status ? [{ id: 'kid', remoteId: 'kid', title: 'Race review', status: 'regular', custom: all }] : [];
  const part = tool({
    toolCallId: 'task',
    toolName: 'mcp__mainframe__delegate_task',
    args: { task: 'Write the test' },
    result: JSON.stringify({ taskId: taskId(), childChatId: 'kid', status: 'running' }),
  });
  return show({ parts: [part], adapterId: 'codex', events: {} });
}
const stops = () => screen.queryAllByRole('button', { name: /^Stop(ping)? / });
const stop = () => screen.getByTestId('chat-task-stop-agent');
const agentToggle = () => screen.getByTestId('chat-row-agent-toggle');
const foldTwice = () => {
  const fold = screen.getByTestId(/^chat-work-toggle-/);
  fireEvent.click(fold);
  expect(stops()).toEqual([]);
  fireEvent.click(fold);
};

afterEach(() => vi.useRealTimers());
beforeEach(async () => {
  roots++;
  facade = await connectTaskStops();
  useUiPrefs.setState({ finishedWork: 'open' });
  toast.success.mockClear();
  toast.error.mockClear();
  vi.mocked(stopBackgroundTask).mockReset().mockResolvedValue(undefined);
  vi.mocked(cancelDelegatedTask).mockReset().mockResolvedValue(undefined);
});

it('stops the first task of an agent that runs, in one request, apart from another agent’s', async () => {
  await show({
    parts: [agent(), agent({ toolCallId: 'other' })],
    tasks: [{ status: 'completed', id: 'old' }, {}, { id: 'second' }, { id: 'bg-other', toolUseId: 'other' }],
  });
  const other = screen.getByTestId('chat-task-stop-other');
  expect(stops()).toEqual([stop(), other]);
  expect(stop()).toHaveAccessibleName('Stop Review the diff');
  fireEvent.click(stop());
  fireEvent.click(stop());
  expect(stop()).toHaveAttribute('aria-disabled', 'true');
  expect(other).not.toHaveAttribute('aria-disabled');
  // The request is kept while its row is out of the document.
  foldTwice();
  expect(stop()).toHaveAccessibleName('Stopping Review the diff');
  fireEvent.click(stop());
  expect(facade.cancels()).toEqual([{ method: 'session/cancel', params: { sessionId: childOf(CHAT, 'agent') } }]);
  expect(stopBackgroundTask).not.toHaveBeenCalled();
});

it('says so once, and offers it again when it fails', async () => {
  await show({ announced: 'calls' });
  fireEvent.click(stop());
  facade.answer('gone');
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Could not stop “Review the diff”', expect.anything()));
  expect(stop()).toHaveAccessibleName('Stop Review the diff');
  fireEvent.click(stop());
  facade.answer();
  facade.taskEnd(CHAT, bg());
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Stopped “Review the diff”'));
});

it.each<[string, () => void, boolean]>([
  ['its child goes idle, cancelled', () => facade.agentIdle(CHAT, 'agent'), true],
  ['its child ends on its own first', () => facade.agentIdle(CHAT, 'agent', 'end_turn'), false],
  ['nothing ends it in time', () => vi.advanceTimersByTime(WORK_STOP_CONFIRM_MS), false],
])('says an agent stopped only once seen to: %s', async (_what, then, said) => {
  await show();
  vi.useFakeTimers();
  fireEvent.click(stop());
  await act(async () => undefined);
  expect(toast.success).not.toHaveBeenCalled();
  then();
  await act(async () => undefined);
  expect(toast.success).toHaveBeenCalledTimes(said ? 1 : 0);
  expect(facade.cancels()).toHaveLength(1);
});

it('is reached with Tab after its row, before Open, pressed with the keyboard, and leaves the focus on its row', async () => {
  const view = await show();
  agentToggle().focus();
  await userEvent.tab();
  expect(stop()).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  expect(facade.cancels()).toHaveLength(1);
  expect(agentToggle()).toHaveAttribute('aria-expanded', 'false');
  await userEvent.tab();
  expect(screen.getByTestId('chat-task-open-agent')).toHaveFocus();

  // The work ends with the focus on Stop.
  stop().focus();
  vi.mocked(listBackgroundTasks).mockResolvedValue([listed({ status: 'stopped' })]);
  view.rerender(scene({ events: {} }));
  await waitFor(() => expect(stops()).toEqual([]));
  expect(agentToggle()).toHaveFocus();
});

it.each<[string, Scene, number]>([
  ['an agent that waits on you', { parts: [agent(running)], pending: ['agent'] }, 1],
  ['another CLI’s', { adapterId: 'codex' }, 0],
  ['one whose CLI is not known', { adapterId: '' }, 0],
  ['one that is not listed', { tasks: [], parts: [agent(running)] }, 0],
  ['another call’s', { tasks: [{ toolUseId: 'other' }] }, 0],
  ['one that stopped', { tasks: [{ status: 'stopped' }] }, 0],
  ['one that completed', { tasks: [{ status: 'completed' }] }, 0],
  ['one the connection never announced', { announced: 'nothing' }, 0],
  ['one whose child no longer offers a stop', { announced: 'withdrawn' }, 0],
  ['one the daemon recovered', { tasks: [{ recovered: true }] }, 0],
  ['a foreground one, which no ACP item stands for', { announced: 'nothing', tasks: [{ foreground: true }] }, 1],
])('is offered for an agent the CLI can stop, and no other: %s', async (_what, given, offered) => {
  await show(given);
  expect(screen.getByTestId('chat-row-agent')).toBeInTheDocument();
  expect(stops()).toHaveLength(offered);
});

it.each(['running', 'waiting', 'queued'])(
  'stops a %s delegated task by its own route, in one request',
  async (status) => {
    await showTask(status);
    const taskStop = () => screen.getByTestId(`chat-tool-delegate-task-stop-${taskId()}`);
    expect(stops()).toEqual([taskStop()]);
    expect(taskStop()).toHaveAccessibleName('Stop Race review');
    vi.mocked(cancelDelegatedTask).mockReturnValue(new Promise(() => undefined));
    fireEvent.click(taskStop());
    fireEvent.click(taskStop());
    expect(vi.mocked(cancelDelegatedTask).mock.calls).toEqual([['chat-fixture', taskId()]]);
    foldTwice();
    expect(taskStop()).toHaveAccessibleName('Stopping Race review');
  },
);

it.each<[string, Parameters<typeof showTask>]>([
  ['completed', ['completed']],
  ['failed', ['failed']],
  ['cancelled', ['cancelled']],
  ['interrupted', ['interrupted']],
  ['completed, in a chat that goes on', ['completed', { isRunning: true }]],
  ['another task of the same chat', ['running', {}, { taskId: 'next' }]],
  ['of no known parent', ['running', { parentChatId: undefined }]],
  ['not listed', [undefined]],
])('is not offered for a delegated task that is %s', async (_what, given) => {
  await showTask(...given);
  expect(screen.getByTestId('chat-tool-delegate-task-card')).toBeInTheDocument();
  expect(stops()).toEqual([]);
});

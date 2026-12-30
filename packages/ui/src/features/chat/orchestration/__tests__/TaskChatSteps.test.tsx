/**
 * A sub-agent's steps inside its row, over the real `useTaskChat`: the
 * child's controller is faked at the registry, as the row finds it.
 */
import { Profiler, type ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  createChatThreadState,
  reduceChatThreadState,
  type ChatThreadState,
} from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import {
  TurnFixture,
  assistant,
  bash,
  failed,
  openAgentWork,
  running,
  text,
  tool,
  user,
} from '../../messages/turn/__tests__/fixtures';

class FakeController {
  state: ChatThreadState = createChatThreadState('kid');
  readonly listeners = new Set<() => void>();
  readonly release = vi.fn();
  readonly holdActive = vi.fn(() => this.release);
  readonly unsubscribe = vi.fn();
  readonly subscribeLive = vi.fn(() => this.unsubscribe);
  readonly liveHistory = { hasMore: false };
  readonly loadEarlierLive = vi.fn(async () => true);
  getState = () => this.state;
  subscribeState = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  set(state: Partial<ChatThreadState>) {
    this.state = { ...this.state, ...state };
    this.listeners.forEach((listener) => listener());
  }
}

const f = vi.hoisted(() => ({ controller: null as unknown, list: vi.fn() }));
vi.mock('@/features/sessions/runtime/chat-controller-registry', () => ({
  chatControllerRegistry: { getOrCreate: () => f.controller },
}));
vi.mock('@/lib/api/background-tasks', () => ({ listBackgroundTasks: f.list }));
vi.mock('@/features/workspace-chat/OwnFiles', () => ({
  OwnFiles: ({ chatId, children }: { chatId: string; children: ReactNode }) => (
    <div data-testid="own-files" data-chat={chatId}>
      {children}
    </div>
  ),
}));

import { RunningTaskPreview, TaskChatSteps, type TaskChatStepsProps } from '../TaskChatSteps';

let controller: FakeController;
let rows = 0;
beforeEach(() => {
  f.controller = controller = new FakeController();
  f.list.mockReset().mockResolvedValue([]);
});

type Messages = ChatThreadState['messages'];
const steps = (props: Partial<TaskChatStepsProps> = {}) => (
  <TaskChatSteps chatId="kid" taskId="task_kid" messageId="m-parent" toolCallId="tu-1" outcome="done" {...props} />
);
function show(state: Partial<ChatThreadState>, props?: Partial<TaskChatStepsProps>, host = steps(props)) {
  controller.set({ loadState: { type: 'ready' }, ...state });
  return render(
    <DaemonPortProvider port={31415}>
      <TurnFixture rootId={`task-chat-${++rows}`} messages={[]}>
        {host}
      </TurnFixture>
    </DaemonPortProvider>,
  );
}
const NOTE = 'chat-tool-delegate-task-empty-task_kid';
const FAILED = 'Couldn’t load the sub-agent’s steps · The worker didn’t send it';
const BOOM = { type: 'error', error: new Error('boom') } as const;

it.each<[string, ChatThreadState['loadState'], Messages, string]>([
  ['it loads', { type: 'loading' }, [], 'Loading the sub-agent’s steps…'],
  ['it could not be loaded', BOOM, [], FAILED],
  ['it could not be loaded again, over the messages it has', BOOM, [user('Held')], FAILED],
  ['it has no messages', { type: 'ready' }, [], 'No messages yet.'],
])('says how the task’s chat stands when %s', (_when, loadState, messages, note) => {
  show({ loadState, messages });
  const row =
    loadState.type === 'loading'
      ? screen.getByRole('status')
      : loadState.type === 'error'
        ? screen.getByRole('alert')
        : screen.getByTestId(NOTE);
  expect(row).toHaveTextContent(note);
  expect(screen.queryAllByText(/Held/)).toHaveLength(messages.length);
});

it('shows the latest twenty messages, with the task’s own files, and opens the full chat for the rest', async () => {
  const onOpen = vi.fn();
  const said = (count: number) => Array.from({ length: count }, (_, i) => user(`said ${i}.`, `m${i}`));
  show({ messages: said(25) }, { onOpen });
  // Another worktree's, perhaps: its files are read as its chat has them.
  expect(screen.getByTestId('own-files')).toHaveAttribute('data-chat', 'kid');
  const own = within(screen.getByTestId('own-files'));
  expect(own.getAllByText(/^said/).map((said) => said.textContent)).toEqual(
    said(25)
      .slice(5)
      .map(({ content }) => (content[0] as { text: string }).text),
  );
  expect(screen.getByText('5 earlier messages')).toBeVisible();
  await userEvent.click(screen.getByTestId('chat-tool-delegate-task-open-full-task_kid'));
  expect(onOpen).toHaveBeenCalledTimes(1);

  act(() => controller.set({ messages: said(20) }));
  expect(screen.queryByTestId('chat-tool-delegate-task-open-full-task_kid')).toBeNull();
});

const BRIEF = 'Review the migration plan. '.repeat(30).trim();
it.each([
  ['the user', BRIEF, []],
  [
    'another agent',
    `<mainframe-agent-message from="peer" kind="send">${BRIEF}</mainframe-agent-message>`,
    ['From another session'],
  ],
])('keeps the parent’s brief, clamped, once its message left the window and %s repeats it', async (_who, again, by) => {
  const earlier = Array.from({ length: 24 }, (_, i) => assistant([text(`step ${i}`)], `a${i}`));
  show({ messages: [...earlier, user(again, 'follow-up')] }, { prompt: BRIEF, toolCallId: `tu-${by.length}` });
  const prompt = within(screen.getByTestId('chat-agent-prompt'));
  expect(prompt.queryByTestId('chat-agent-message-attribution')).toBeNull();
  expect(screen.queryAllByTestId('chat-agent-message-card-follow-up').map((card) => card.textContent)).toEqual(
    by.map((from) => expect.stringContaining(from)),
  );
  await userEvent.click(prompt.getByText(/^Asked:/));
  expect(screen.getByTestId('chat-agent-prompt')).toHaveAttribute('data-state', 'open');
  expect(screen.getAllByText(BRIEF)).toHaveLength(2);
});

it('opens the final failure', () => {
  show({ messages: [user('Run checks'), assistant([bash('first', 'ls', failed), bash('last', 'pwd', failed)])] });
  expect(screen.getByTestId('chat-row-first-toggle')).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByTestId('chat-row-last-toggle')).toHaveAttribute('aria-expanded', 'true');
});

it('shows only three live steps, and the ones before them on request', async () => {
  controller.liveHistory.hasMore = true;
  const ids = ['one', 'two', 'three', 'four'];
  const shown = () => ids.filter((id) => screen.queryByTestId(`chat-row-${id}-toggle`));
  show({ messages: [user('Run checks'), ...ids.map((id) => assistant([bash(id, 'ls')], id))] }, { outcome: 'going' });
  expect(shown()).toEqual(['two', 'three', 'four']);
  await userEvent.click(screen.getByRole('button', { name: 'Earlier steps' }));
  expect(controller.loadEarlierLive).toHaveBeenCalledOnce();
  expect(shown()).toEqual(ids);
});

it('knows what its sub-agents do: which still run, which the daemon lists, and which went with their turn', async () => {
  f.list.mockResolvedValue([{ id: 'bg', toolUseId: 'launched', status: 'running', startedAt: 1 }]);
  show({}, { outcome: 'going' });
  expect(f.list).not.toHaveBeenCalled();
  const agent = (id: string, over: object = running) => tool({ toolCallId: id, toolName: 'Task', ...over });
  const messages = [
    assistant([agent('earlier')], 'a1'),
    user('Go on'),
    assistant([agent('running'), agent('launched', { result: 'Started' })], 'a2'),
  ];
  await act(async () => controller.set({ runState: { type: 'running', runId: 'r' } as never, messages }));
  expect(f.list).toHaveBeenCalledWith('kid', expect.anything());
  openAgentWork();
  const runs = (id: string) =>
    screen.getByTestId(`chat-row-${id}-toggle`).querySelector('[data-status=running]') !== null;
  expect(['earlier', 'running', 'launched'].map(runs)).toEqual([false, true, true]);
});

it('says when its request waits on you, and leaves the request to the parent’s composer', () => {
  controller.state = reduceChatThreadState(controller.state, {
    type: 'permission.requested',
    requestId: 'req',
    request: { requestId: 'req', toolUseId: 'cmd', toolName: 'Bash', input: {}, suggestions: [] },
    options: [],
  });
  show({ messages: [user('Go'), assistant([bash('cmd', 'ls', running)])] }, { outcome: 'going' });
  expect(screen.getByTestId('chat-agent-progress')).toHaveAttribute('data-phase', 'needs-you');
  expect(screen.queryByTestId('chat-permission-gate')).toBeNull();
});

// What a delegated child's stream costs its parent (#555); the daemon's side is `hub_tests_delegated_stream_tests.rs`.
it('holds the child’s stream while it is open, and re-renders only itself for each update', () => {
  const UPDATES = 50;
  const parent = vi.fn();
  const row = vi.fn();
  function Parent() {
    parent();
    return (
      <Profiler id="row" onRender={row}>
        {steps({ outcome: 'going' })}
      </Profiler>
    );
  }
  const view = show({}, {}, <Parent />);
  expect([controller.subscribeLive.mock.calls.length, controller.holdActive.mock.calls.length]).toEqual([1, 1]);
  parent.mockClear();
  row.mockClear();
  for (let update = 1; update <= UPDATES; update++) {
    const reply = assistant([text(`W${'ork'.repeat(update)}`)], 'stream', { running: true });
    act(() => controller.set({ messages: [reply] }));
  }
  expect(screen.getByTestId('chat-step-text')).toBeInTheDocument();
  expect(parent).not.toHaveBeenCalled();
  expect(row.mock.calls.length).toBeGreaterThanOrEqual(UPDATES);
  // Two commits per update (the step and its streaming text) and one as the stream settles.
  expect(row.mock.calls.length).toBeLessThanOrEqual(UPDATES * 2 + 1);

  expect(controller.release).not.toHaveBeenCalled();
  view.unmount();
  expect([controller.unsubscribe.mock.calls.length, controller.release.mock.calls.length]).toEqual([1, 1]);
});

it('says under a closed row what the running task does now, and lets go of its stream with the row', () => {
  const read = tool({ toolCallId: 'r', toolName: 'Read', args: { file_path: 'docs/quota.md' } });
  const row = <RunningTaskPreview chatId="kid" rowKey="closed" failed={false} />;
  const { unmount } = show({ messages: [user('Go'), assistant([text('Looking.'), read], 'a')] as Messages }, {}, row);
  expect(screen.getByTestId('chat-agent-preview')).toHaveTextContent(/^Reading .*quota\.md$/);
  unmount();
  expect(controller.release).toHaveBeenCalledOnce();
});

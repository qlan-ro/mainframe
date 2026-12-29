import { beforeEach, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { TaskStatus } from '@qlan-ro/mainframe-types';
import type { SessionCustom } from '@/features/sessions/view-model/chat-to-thread-custom';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import type { ToolPart, TurnUnit } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import type { TaskResultMarker } from '@qlan-ro/mainframe-client-core/transcript/markers/agent-message';
import { NativeSessionNavigation } from '../../thread/native-session-navigation';
import { TranscriptScopeProvider } from '../../messages/turn/transcript-scope';
import { auiState, entry, setSessions, switchToThread } from './fixtures';

const f = vi.hoisted(() => ({
  unarchive: vi.fn(async () => undefined),
  delivered: undefined as TaskResultMarker | undefined,
}));
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (sel: (s: typeof auiState) => unknown) => sel(auiState),
  useAui: () => ({
    threads: {
      switchToThread,
      item: () => ({ unarchive: f.unarchive }),
      getState: () => ({ mainThreadId: auiState.threadListItem?.id, threadItems: auiState.threads.threadItems }),
    },
  }),
}));
vi.mock('../use-task-result', () => ({ useTaskResult: () => f.delivered }));
vi.mock('../../messages/turn/AgentSteps', () => ({
  AgentSteps: (props: { prompt?: string; result?: string; outcome: string; messages: TranscriptMessage[] }) => (
    <div data-testid="steps">
      {[props.outcome, props.prompt, props.result].join('|')}
      {props.messages.flatMap((message) => message.content.map((part) => (part.type === 'text' ? part.text : '')))}
    </div>
  ),
}));
vi.mock('../TaskChatSteps', async (original) => {
  const { TaskChatSteps } = await original<typeof import('../TaskChatSteps')>();
  return {
    RunningTaskPreview: ({ chatId }: { chatId: string }) => <div data-testid="running-preview">{chatId}</div>,
    TaskChatSteps: (props: React.ComponentProps<typeof TaskChatSteps>) =>
      props.fullTranscript ? (
        <TaskChatSteps {...props} />
      ) : (
        <div data-testid="steps">{[props.chatId, props.taskId, props.outcome, props.result].join('|')}</div>
      ),
  };
});
vi.mock('../use-task-chat', async () => {
  const { createChatThreadState } = await import('@qlan-ro/mainframe-client-core/controller/chat-thread-state');
  return {
    useTaskChat: (chatId: string, expanded: boolean) => ({
      messages: chatId === 'kid' && expanded ? [{ content: [{ type: 'text', text: 'Child transcript loaded.' }] }] : [],
      hiddenCount: 0,
      loadState: { type: 'ready' },
      pendingToolIds: new Set(),
      state: createChatThreadState(chatId),
      world: { runs: false, tasks: null, live: false },
    }),
  };
});
vi.mock('@/features/chat/thread/ChatThread', () => ({ ChatThread: () => null }));
vi.mock('@/features/chat/thread/ChatSelectionToolbar', () => ({ ChatSelectionToolbar: () => null }));
vi.mock('@/features/workspace-chat/use-conversation-thread', () => ({ useConversationThread: () => ({}) }));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));
vi.mock('@/features/sessions/runtime/use-chat-controller', async () => {
  const { createChatThreadState } = await import('@qlan-ro/mainframe-client-core/controller/chat-thread-state');
  const state = createChatThreadState('kid');
  return { useChatController: () => ({ getState: () => state, subscribeState: () => () => undefined }) };
});
vi.mock('@/features/workspace-chat/DraftKeeper', () => ({ DraftKeeper: () => null }));
vi.mock('@/features/workspace-chat/OwnFiles', () => ({
  OwnFiles: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('@/features/side-chat/SideChatToggle', () => ({ SideChatToggle: () => null }));
vi.mock('@/features/chat/thread/ChatHeaderParentLink', () => ({ ChatHeaderParentLink: () => null }));
vi.mock('@/features/side-chat/use-side-chat-tab', () => ({ useSideChatTab: () => undefined }));

import { useLayoutStore } from '@/store/layout';
import { ChatTabBody } from '@/features/workspace-chat/ChatTabBody';
import { DelegateRow } from '../DelegateRow';

const ARGS = { task: 'Review the diff for races', role: 'review' };
const returned = (over: object = {}) =>
  JSON.stringify({ taskId: 'task_kid', childChatId: 'kid', title: 'Task: Review', status: 'running', ...over });
const delivered = (status: TaskStatus, body: string) =>
  ({ taskId: 'task_kid', chatId: 'kid', status, body }) as TaskResultMarker;

let rows = 0;
let key = '';
function row(
  props: Partial<Pick<ToolPart, 'toolName' | 'args' | 'result' | 'isError' | 'timing'>> = { result: returned() },
  live = true,
) {
  const part = {
    type: 'tool-call',
    toolCallId: 'tu-1',
    toolName: 'mcp__mainframe__delegate_task',
    args: ARGS,
    argsText: JSON.stringify(ARGS),
    status: { type: 'complete' },
    ...props,
  } as unknown as ToolPart;
  const unit: TurnUnit = { key, messageId: 'm', index: 0, part };
  return (
    <TooltipProvider>
      <TranscriptScopeProvider value={{ rootThreadId: 'parent', ancestors: [], pendingToolIds: new Set(), live }}>
        <DelegateRow unit={unit} part={part} />
      </TranscriptScopeProvider>
    </TooltipProvider>
  );
}

const LISTED = { taskId: 'task_kid', role: 'review' } as const;
const listed = (status: TaskStatus, over: Partial<SessionCustom> = {}): Partial<SessionCustom> => ({
  parentChatId: 'parent',
  delegation: { ...LISTED, status },
  ...over,
});
/** The session list: the parent, and the child as `custom` says, if it is listed. */
function list(custom?: Partial<SessionCustom>, status: 'regular' | 'archived' = 'regular') {
  setSessions(entry('parent'), custom ? [{ ...entry('kid', custom, 'Race review'), status }] : []);
}
const card = () => screen.getByTestId('chat-tool-delegate-task-card');
const toggle = () => screen.getByTestId('chat-tool-delegate-task-card-toggle');
const openButton = () => screen.getByTestId('chat-tool-delegate-task-open-task_kid');
const workspaceTabs = () => useLayoutStore.getState().run?.panes.flatMap((pane) => pane.tabs) ?? [];

beforeEach(() => {
  key = `row-${++rows}`;
  f.delivered = undefined;
  vi.clearAllMocks();
  useLayoutStore.setState({
    layout: { top: ['chat'], topFlex: {} },
    run: null,
    sessions: new Map(),
    activeSessionId: 'parent',
  });
});

interface Case {
  child?: Partial<SessionCustom>;
  delivered?: TaskResultMarker;
  result?: string;
  live?: boolean;
  /** The row's status, its words, and whether it offers Stop. */
  reads: [status: string, words: string, stop?: 'stop'];
}
const FAILED = delivered('failed', 'Out of budget');
it.each<[string, Case]>([
  ['queued', { child: listed('queued'), reads: ['queued', 'queued', 'stop'] }],
  ['running', { child: listed('running'), reads: ['running', 'running', 'stop'] }],
  ['waiting', { child: listed('waiting'), reads: ['needs-you', 'waiting on you', 'stop'] }],
  ['completed', { child: listed('completed'), reads: ['success', 'completed'] }],
  ['failed', { child: listed('failed'), reads: ['failed', 'failed'] }],
  ['cancelled', { child: listed('cancelled'), reads: ['stopped', 'stopped'] }],
  ['interrupted', { child: listed('interrupted'), reads: ['interrupted', 'interrupted'] }],
  ['completed and resumed', { child: listed('completed', { isRunning: true }), reads: ['running', 'running'] }],
  [
    'delivered, before the list says so',
    { child: listed('running'), delivered: delivered('completed', 'Done'), reads: ['success', 'completed'] },
  ],
  [
    'delivered failed, still listed as running',
    { child: listed('running'), delivered: FAILED, reads: ['failed', 'failed'] },
  ],
  [
    'delivered failed, listed as completed',
    { child: listed('completed'), delivered: FAILED, reads: ['failed', 'failed'] },
  ],
  [
    'failed, whose chat winds down',
    { child: listed('failed', { isRunning: true }), delivered: FAILED, reads: ['failed', 'failed'] },
  ],
  [
    'returned failed by a call that waited, not listed',
    { result: returned({ status: 'failed' }), live: false, reads: ['failed', 'failed'] },
  ],
  ['launched, not listed yet', { reads: ['running', 'running'] }],
  ['launched, which nothing reports on any more', { live: false, reads: ['unknown', 'no result'] }],
])('reads a task that is %s', (_how, { child, result = returned(), live, reads: [status, words, stop], ...rest }) => {
  f.delivered = rest.delivered;
  list(child);
  render(row({ result }, live));
  const receipt = screen.getByTestId('chat-tool-delegate-task-card-receipt').querySelector('[data-status]')!;
  expect([receipt.getAttribute('data-status'), receipt.textContent]).toEqual([status, words]);
  expect(screen.queryAllByRole('button', { name: 'Stop Race review' })).toHaveLength(stop ? 1 : 0);
});

const MINUTE = 60_000;
const ago = (minutes: number) => new Date(Date.now() - minutes * MINUTE).toISOString();
it.each<[string, Partial<SessionCustom> | undefined, object, string]>([
  ['a running task since it was created', listed('running'), { createdAt: ago(5) }, 'running · 5m 00s'],
  ['one whose return has no start since the call', listed('running'), {}, 'running · 9m 00s'],
  [
    'what a call that waited says it took',
    listed('completed'),
    { status: 'completed', createdAt: ago(8), completedAt: ago(5) },
    'completed · 3m 00s',
  ],
  [
    'one that finished later by when its chat says it ended',
    listed('completed', { delegation: { ...LISTED, status: 'completed', completedAt: ago(1) } }),
    { createdAt: ago(5) },
    'completed · 4m 00s',
  ],
  ['nothing for one with no end on record', listed('completed'), { createdAt: ago(5) }, 'completed'],
  [
    'nothing for one resumed after it finished',
    listed('completed', { isRunning: true }),
    { createdAt: ago(5) },
    'running',
  ],
])('times %s, never the call that started it', (_what, child, result, words) => {
  list(child);
  const startedAt = Date.now() - 9 * MINUTE;
  render(row({ result: returned(result), timing: { startedAt, completedAt: startedAt + 400 } }));
  expect(screen.getByTestId('chat-tool-delegate-task-card-receipt')).toHaveTextContent(new RegExp(`^${words}$`));
});

it.each([
  ['a listed task', 'regular'],
  ['an archived one, without restoring it,', 'archived'],
] as const)('opens %s beside the parent, which stays the conversation', async (_what, status) => {
  list(listed('running'), status);
  render(row());
  expect(card()).toHaveTextContent('Delegated');
  expect(card()).toHaveTextContent('Race review');
  expect(card()).toHaveAttribute('data-activity-id', 'tu-1');
  expect(openButton()).toHaveAccessibleName('Open Race review in the workspace');
  expect(openButton()).toHaveAttribute('data-transcript-desktop-action');
  await userEvent.click(openButton());
  expect(workspaceTabs()).toEqual([
    { id: 'chat-kid', kind: 'chat', title: 'Race review', chatId: 'kid', role: 'task' },
  ]);
  expect(switchToThread).not.toHaveBeenCalled();
  expect(f.unarchive).not.toHaveBeenCalled();
});

it('opens a task the list does not hold by its id, on its whole transcript', async () => {
  list();
  render(row());
  expect(card()).toHaveTextContent('Task: Review');
  await userEvent.click(openButton());
  const [tab] = workspaceTabs();
  expect(tab).toEqual({ id: 'chat-kid', kind: 'chat', title: 'Task: Review', chatId: 'kid', role: 'task' });
  render(
    <TooltipProvider>
      <ChatTabBody tab={tab!} chatId="kid" active />
    </TooltipProvider>,
  );
  expect(await screen.findByTestId('chat-tool-delegate-task-transcript-kid')).toHaveTextContent(
    'Child transcript loaded.',
  );
  expect(switchToThread).not.toHaveBeenCalled();
});

it('opens an archived task natively without restoring it', async () => {
  list(listed('running'), 'archived');
  const open = vi.fn();
  render(<NativeSessionNavigation.Provider value={open}>{row()}</NativeSessionNavigation.Provider>);
  const button = screen.getByRole('button', { name: 'Open Race review' });
  expect(button).not.toHaveAttribute('data-transcript-desktop-action');
  await userEvent.click(button);
  expect(open).toHaveBeenCalledWith('kid', 'task');
  expect(f.unarchive).not.toHaveBeenCalled();
  expect(workspaceTabs()).toEqual([]);
});

it.each([
  ['its chat’s steps', { result: returned() }, undefined, 'kid|task_kid|going|'],
  [
    'with the result the parent received',
    { result: returned() },
    delivered('completed', 'No races found.'),
    'kid|task_kid|done|No races found.',
  ],
  [
    'with what a call that waited returned',
    { result: returned({ status: 'failed', error: 'Out of budget', summary: 'Half done' }) },
    undefined,
    'kid|task_kid|failed|Out of budget Half done',
  ],
  ['the task until the call returns', {}, undefined, `unknown|${ARGS.task}|`],
  [
    'why the call was refused',
    { result: 'Too many delegated tasks for this chat.', isError: true },
    undefined,
    `failed|${ARGS.task}|Too many delegated tasks for this chat.`,
  ],
])('shows %s once opened', async (_what, props, marker, body) => {
  f.delivered = marker;
  list();
  render(row(props));
  expect(screen.queryByTestId('steps')).toBeNull();
  await userEvent.click(toggle());
  expect((await screen.findByTestId('steps')).textContent!.replace(/\s+/g, ' ')).toBe(body);
});

it('opens itself each time it starts waiting on you, also after you closed it', async () => {
  const status = () => screen.getByTestId('chat-tool-delegate-task-card-receipt').querySelector('[data-status]');
  list(listed('running', { delegatedWaiting: true }));
  const { rerender } = render(row());
  expect(await screen.findByTestId('steps')).toBeVisible();
  expect(status()).toHaveAttribute('data-status', 'needs-you');
  await userEvent.click(toggle());
  expect(card()).toHaveAttribute('data-state', 'closed');
  list(listed('running'));
  act(() => rerender(row()));
  expect(card()).toHaveAttribute('data-state', 'closed');
  list(listed('running', { hasPending: true }));
  act(() => rerender(row()));
  expect(card()).toHaveAttribute('data-state', 'open');
  expect(status()).toHaveAttribute('data-status', 'needs-you');
});

const GOAL = {
  toolName: 'mcp__mainframe__computer_run',
  args: { app: '/Applications/Notes.app', goal: 'Read the title', mode: 'seeOnly' },
};
it('shows a goal in a Mac app as the task it is, with its chat to open', () => {
  list(listed('completed'));
  render(row({ ...GOAL, result: returned({ status: 'completed', summary: 'It is Draft.' }) }));
  expect(card()).toHaveTextContent('Delegated');
  expect(openButton()).toBeInTheDocument();
});

it.each<[string, Partial<ToolPart>, string]>([
  ['not answered', { result: '{"state":"waitingForApproval","app":{"name":"Notes"}}' }, 'not answered yet'],
  ['refused', { result: 'The person said no. Stop.', isError: true }, 'you said no'],
])('shows a goal whose app is %s as the question it was', (_name, over, receipt) => {
  list();
  render(row({ ...GOAL, ...over }));
  expect(card()).toHaveTextContent('Asked to see');
  expect(card()).toHaveTextContent('Notes');
  expect(card()).toHaveTextContent(receipt);
  expect(card()).not.toHaveTextContent('Delegated');
});

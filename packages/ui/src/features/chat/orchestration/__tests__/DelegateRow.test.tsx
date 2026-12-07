import { NativeSessionNavigation } from '../../thread/native-session-navigation';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SessionCustom } from '@/features/sessions/view-model/chat-to-thread-custom';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import type { ToolPart, TurnUnit } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import type { TaskResultMarker } from '@qlan-ro/mainframe-client-core/transcript/markers/agent-message';
import { TranscriptScopeProvider } from '../../messages/turn/transcript-scope';
import { auiState, entry, setSessions, switchToThread } from './fixtures';

const { unarchive, result } = vi.hoisted(() => ({
  unarchive: vi.fn().mockResolvedValue(undefined),
  result: { current: undefined as TaskResultMarker | undefined },
}));

vi.mock('@assistant-ui/react', () => ({
  useAuiState: (sel: (s: typeof auiState) => unknown) => sel(auiState),
  useAui: () => ({
    threads: {
      switchToThread,
      item: () => ({ unarchive }),
      getState: () => ({ mainThreadId: auiState.threadListItem?.id, threadItems: auiState.threads.threadItems }),
    },
  }),
}));
vi.mock('../use-task-result', () => ({ useTaskResult: () => result.current }));
vi.mock('../../messages/turn/AgentSteps', () => ({
  AgentSteps: (props: { prompt?: string; result?: string; outcome: string; messages?: TranscriptMessage[] }) => (
    <div data-testid="stub-steps" data-outcome={props.outcome}>
      {props.prompt}|{props.result}
      {props.messages?.flatMap((message) => message.content.map((part) => (part.type === 'text' ? part.text : '')))}
    </div>
  ),
}));
vi.mock('../TaskChatSteps', async (original) => {
  const { TaskChatSteps } = await original<typeof import('../TaskChatSteps')>();
  return {
    TaskChatSteps: (props: React.ComponentProps<typeof TaskChatSteps>) =>
      props.fullTranscript ? (
        <TaskChatSteps {...props} />
      ) : (
        <div data-testid="stub-task-chat">{`${props.chatId}:${props.taskId}:${props.result ?? ''}`}</div>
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
vi.mock('@/features/workspace-chat/use-conversation-thread', () => ({ useConversationThread: () => ({}) }));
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
const RESULT = JSON.stringify({ taskId: 'task_kid', childChatId: 'kid', title: 'Task: Review', status: 'running' });

const workspaceTabs = () => useLayoutStore.getState().run?.panes.flatMap((pane) => pane.tabs) ?? [];

let rows = 0;
let key = '';
function row(props: { result?: unknown; isError?: boolean }, live = true) {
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

function withChild(custom: Partial<SessionCustom> = {}, status: 'regular' | 'archived' = 'regular') {
  const kid = entry('kid', { delegation: { taskId: 'task_kid', role: 'review', status: 'running' }, ...custom });
  setSessions(entry('parent'), [{ ...kid, title: 'Race review', status }]);
}
const status = () => screen.getByTestId('chat-tool-delegate-task-card-receipt').querySelector('[data-status]')!;
const toggle = () => screen.getByTestId('chat-tool-delegate-task-card-toggle');

beforeEach(() => {
  key = `row-${++rows}`;
  result.current = undefined;
  switchToThread.mockReset();
  unarchive.mockClear();
  useLayoutStore.setState({
    layout: { top: ['chat'], topFlex: {} },
    run: null,
    sessions: new Map(),
    activeSessionId: 'parent',
  });
});

describe('the row', () => {
  it('follows the child chat: its title, its live status, and a way to open it', async () => {
    withChild({ delegation: { taskId: 'task_kid', role: 'review', status: 'waiting' } });
    render(row({ result: RESULT }));
    const card = screen.getByTestId('chat-tool-delegate-task-card');
    expect(card).toHaveTextContent('Delegated');
    expect(card).toHaveTextContent('Race review');
    expect(status()).toHaveTextContent('waiting on you');
    expect(card).toHaveAttribute('data-activity-id', 'tu-1');

    await userEvent.click(screen.getByTestId('chat-tool-delegate-task-open-task_kid'));
    // Beside the parent, in the workspace; the parent stays the conversation.
    expect(workspaceTabs()).toEqual([
      { id: 'chat-kid', kind: 'chat', title: 'Race review', chatId: 'kid', role: 'task' },
    ]);
    expect(switchToThread).not.toHaveBeenCalled();
    expect(unarchive).not.toHaveBeenCalled();
  });

  it.each([
    ['queued', 'queued', 'queued'],
    ['running', 'running', 'running'],
    ['completed', 'success', 'completed'],
    ['failed', 'failed', 'failed'],
    ['cancelled', 'stopped', 'stopped'],
    ['interrupted', 'interrupted', 'interrupted'],
  ] as const)('reads a %s task as %s', (task, shown, words) => {
    withChild({ delegation: { taskId: 'task_kid', role: 'review', status: task } });
    render(row({ result: RESULT }));
    expect(status()).toHaveAttribute('data-status', shown);
    expect(status()).toHaveTextContent(words);
  });

  it('is running again while a finished task’s chat is resumed', () => {
    withChild({ delegation: { taskId: 'task_kid', role: 'review', status: 'completed' }, isRunning: true });
    render(row({ result: RESULT }));
    expect(status()).toHaveAttribute('data-status', 'running');
  });

  it.each([
    ['still listed as running', { delegation: { taskId: 'task_kid', role: 'review', status: 'running' } }],
    ['listed as completed', { delegation: { taskId: 'task_kid', role: 'review', status: 'completed' } }],
    [
      'whose chat still winds down',
      { delegation: { taskId: 'task_kid', role: 'review', status: 'failed' }, isRunning: true },
    ],
  ] as const)('reads a task that came back failed as failed, %s', (_how, custom) => {
    result.current = { taskId: 'task_kid', chatId: 'kid', status: 'failed', body: 'Out of budget' };
    withChild(custom);
    render(row({ result: RESULT }));
    expect(status()).toHaveAttribute('data-status', 'failed');
    expect(screen.getByTestId('chat-tool-delegate-task-card').querySelector('.animate-spin')).toBeNull();
  });

  it('reads the failure a call that waited returned, with no chat in the list', async () => {
    setSessions(entry('parent'));
    const failed = {
      taskId: 'task_kid',
      childChatId: 'kid',
      status: 'failed',
      error: 'Out of budget',
      summary: 'Half done',
    };
    render(row({ result: JSON.stringify(failed) }, false));
    expect(status()).toHaveAttribute('data-status', 'failed');
    await userEvent.click(toggle());
    const body = await screen.findByTestId('stub-task-chat');
    expect(body).toHaveTextContent('Out of budget');
    expect(body).toHaveTextContent('Half done');
  });

  it('offers Stop while the list says it runs, and not over a delivered result', () => {
    withChild({ parentChatId: 'parent' });
    const view = render(row({ result: RESULT }));
    expect(screen.getByTestId('chat-tool-delegate-task-stop-task_kid')).toHaveAccessibleName('Stop Race review');
    view.unmount();
    result.current = { taskId: 'task_kid', status: 'completed', body: 'Done' } as TaskResultMarker;
    render(row({ result: RESULT }));
    expect(screen.queryByTestId('chat-tool-delegate-task-stop-task_kid')).toBeNull();
  });

  it('claims nothing of a launch nothing reports on any more', () => {
    setSessions(entry('parent'));
    render(row({ result: RESULT }, false));
    expect(status()).toHaveAttribute('data-status', 'unknown');
    expect(status()).toHaveTextContent('no result');
  });

  it('restores an archived child as it opens it', async () => {
    withChild({}, 'archived');
    render(row({ result: RESULT }));
    const open = screen.getByTestId('chat-tool-delegate-task-open-task_kid');
    expect(open).toHaveAttribute('data-transcript-desktop-action');
    expect(open).toHaveAccessibleName('Restore Race review and open it in the workspace');
    await userEvent.click(open);
    expect(unarchive).toHaveBeenCalledOnce();
    expect(workspaceTabs().map((tab) => tab.chatId)).toEqual(['kid']);
  });

  it('opens the child by ID when it is absent from the session list', async () => {
    setSessions(entry('parent'));
    render(row({ result: RESULT }));
    expect(screen.getByTestId('chat-tool-delegate-task-card')).toHaveTextContent('Task: Review');
    expect(status()).toHaveAttribute('data-status', 'running');
    await userEvent.click(screen.getByTestId('chat-tool-delegate-task-open-task_kid'));
    expect(workspaceTabs()).toEqual([
      { id: 'chat-kid', kind: 'chat', title: 'Task: Review', chatId: 'kid', role: 'task' },
    ]);
    const [tab] = workspaceTabs();
    if (!tab) throw new Error('Expected the delegate workspace tab');
    render(
      <TooltipProvider>
        <ChatTabBody tab={tab} chatId="kid" active />
      </TooltipProvider>,
    );
    const transcript = await screen.findByTestId('chat-tool-delegate-task-transcript-kid');
    expect(within(transcript).getByText(/Child transcript loaded/)).toBeInTheDocument();
    expect(switchToThread).not.toHaveBeenCalled();
  });
});

describe('what it opens on', () => {
  it('mounts the child’s steps only once opened', async () => {
    withChild();
    render(row({ result: RESULT }));
    expect(screen.queryByTestId('stub-task-chat')).toBeNull();
    await userEvent.click(toggle());
    expect(await screen.findByTestId('stub-task-chat')).toHaveTextContent('kid:task_kid:');
  });

  it('shows the result the parent received, in the row', async () => {
    result.current = { taskId: 'task_kid', chatId: 'kid', status: 'completed', body: 'No races found.' };
    withChild({ delegation: { taskId: 'task_kid', role: 'review', status: 'completed' } });
    render(row({ result: RESULT }));
    await userEvent.click(toggle());
    expect(await screen.findByTestId('stub-task-chat')).toHaveTextContent('kid:task_kid:No races found.');
  });

  it('shows the task until the call returns', async () => {
    setSessions(entry('parent'));
    render(row({ result: undefined }));
    await userEvent.click(toggle());
    expect(screen.getByTestId('stub-steps')).toHaveTextContent('Review the diff for races|');
  });

  it('shows why a call was refused', async () => {
    setSessions(entry('parent'));
    render(row({ result: 'Too many delegated tasks for this chat.', isError: true }));
    await userEvent.click(toggle());
    expect(screen.getByTestId('stub-steps')).toHaveTextContent('Too many delegated tasks');
    expect(screen.getByTestId('stub-steps')).toHaveAttribute('data-outcome', 'failed');
  });
});

describe('a task that waits on you', () => {
  it.each([
    ['its own request', { hasPending: true }],
    ['a request further down its task tree', { delegatedWaiting: true }],
  ])('opens itself for %s', async (_label, custom) => {
    withChild(custom);
    render(row({ result: RESULT }));
    expect(await screen.findByTestId('stub-task-chat')).toBeTruthy();
    expect(status()).toHaveAttribute('data-status', 'needs-you');
  });

  it('opens again when a request rises after you closed it', async () => {
    withChild({ hasPending: true });
    const { rerender } = render(row({ result: RESULT }));
    await screen.findByTestId('stub-task-chat');
    const card = screen.getByTestId('chat-tool-delegate-task-card');
    await userEvent.click(toggle());
    expect(card).toHaveAttribute('data-state', 'closed');
    withChild({ hasPending: false });
    act(() => rerender(row({ result: RESULT })));
    expect(card).toHaveAttribute('data-state', 'closed');
    withChild({ hasPending: true });
    act(() => rerender(row({ result: RESULT })));
    expect(card).toHaveAttribute('data-state', 'open');
  });
});

it('opens an archived task natively without restoring it', async () => {
  withChild({}, 'archived');
  const open = vi.fn();
  render(<NativeSessionNavigation.Provider value={open}>{row({ result: RESULT })}</NativeSessionNavigation.Provider>);
  const button = screen.getByRole('button', { name: 'Open Race review' });
  expect(button).not.toHaveAttribute('data-transcript-desktop-action');
  await userEvent.click(button);
  expect(open).toHaveBeenCalledWith('kid', 'task');
  expect(unarchive).not.toHaveBeenCalled();
  expect(workspaceTabs()).toEqual([]);
});

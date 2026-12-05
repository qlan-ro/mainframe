import { TurnFixture } from '../../messages/turn/__tests__/fixtures';
import { assistant, bash, failed, user } from '../../messages/turn/__tests__/fixtures';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Profiler, useSyncExternalStore, type ReactNode } from 'react';
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { TaskChatView } from '../use-task-chat';

const view = vi.fn<() => TaskChatView>();
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
vi.mock('../use-task-chat', () => ({ useTaskChat: () => useSyncExternalStore(subscribe, view) }));
vi.mock('../../messages/turn/AgentSteps', async (original) => {
  const { AgentSteps } = await original<typeof import('../../messages/turn/AgentSteps')>();
  return {
    AgentSteps: (props: { messages: readonly TranscriptMessage[]; before?: ReactNode; after?: ReactNode }) =>
      props.messages.some((m) => m.content) ? (
        <AgentSteps {...(props as React.ComponentProps<typeof AgentSteps>)} />
      ) : (
        <>
          {props.before}
          <div data-testid="stub-steps">{props.messages.map((m) => m.id).join(',')}</div>
          {props.after}
        </>
      ),
  };
});

vi.mock('@/features/workspace-chat/OwnFiles', () => ({
  OwnFiles: ({ chatId, children }: { chatId: string; children: ReactNode }) => (
    <div data-testid="own-files" data-chat={chatId}>
      {children}
    </div>
  ),
}));

import { createChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { TaskChatSteps } from '../TaskChatSteps';

function show(
  overrides: Partial<TaskChatView>,
  onOpen?: () => void,
  outcome: 'done' | 'going' = 'done',
  prompt?: string,
) {
  view.mockReturnValue({
    messages: [],
    hiddenCount: 0,
    loadState: { type: 'ready' },
    pendingToolIds: new Set(),
    state: createChatThreadState('kid'),
    world: { runs: false, tasks: null, live: true },
    ...overrides,
  });
  const content = (
    <TooltipProvider>
      <TaskChatSteps
        chatId="kid"
        taskId="task_kid"
        messageId="m-parent"
        toolCallId="tu-1"
        outcome={outcome}
        prompt={prompt}
        promptFromChatId="parent"
        onOpen={onOpen}
      />
    </TooltipProvider>
  );
  render(
    <TurnFixture rootId="delegated-fixture" messages={[]}>
      {content}
    </TurnFixture>,
  );
}
const messages = (...ids: string[]) => ids.map((id) => ({ id })) as unknown as TranscriptMessage[];

beforeEach(() => {
  view.mockReset();
});

describe('TaskChatSteps', () => {
  it('reads its files as the task’s chat has them, which can be another worktree’s', () => {
    show({ messages: messages('m1') });
    expect(screen.getByTestId('own-files')).toHaveAttribute('data-chat', 'kid');
    expect(screen.getByTestId('own-files')).toContainElement(screen.getByTestId('stub-steps'));
  });

  it.each([
    [{ type: 'loading' } as const, "Loading the task's chat…"],
    [{ type: 'error', error: new Error('boom') } as const, "Couldn't load the task's chat."],
    [{ type: 'ready' } as const, 'No messages yet.'],
  ])('says why there are no steps yet (%o)', (loadState, text) => {
    show({ loadState });
    expect(screen.getByTestId('chat-tool-delegate-task-empty-task_kid')).toHaveTextContent(text);
  });

  it('shows the latest messages and opens the full chat for the rest', async () => {
    const onOpen = vi.fn();
    show({ messages: messages('m21', 'm22'), hiddenCount: 21 }, onOpen);
    expect(screen.getByTestId('stub-steps')).toHaveTextContent('m21,m22');
    expect(screen.getByTestId('chat-tool-delegate-task-transcript-task_kid')).toHaveTextContent('21 earlier messages');
    await userEvent.click(screen.getByTestId('chat-tool-delegate-task-open-full-task_kid'));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('attributes and clamps the recorded brief when the initial prompt has left the window', async () => {
    const brief = 'Review the migration plan. '.repeat(30).trim();
    show({ messages: [user(brief, 'follow-up')], hiddenCount: 24 }, undefined, 'done', brief);
    expect(screen.getByTestId('chat-agent-message-attribution')).toHaveTextContent('From chat parent');
    const prompt = within(screen.getByTestId('chat-agent-prompt'));
    const expand = prompt.getByRole('button', { name: 'Read more' });
    expect(expand).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(expand);
    expect(screen.getAllByText(brief)).toHaveLength(2);
    expect(prompt.getByRole('button', { name: 'Show less' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('keeps the parent attribution when another agent repeats the brief', () => {
    const brief = 'Review the migration plan.';
    const followUp = user(
      `<mainframe-agent-message from="peer" kind="send">${brief}</mainframe-agent-message>`,
      'follow-up',
    );
    show({ messages: [followUp], hiddenCount: 24 }, undefined, 'done', brief);

    const prompt = within(screen.getByTestId('chat-agent-prompt'));
    expect(prompt.getByTestId('chat-agent-message-attribution')).toHaveTextContent('From chat parent');
    expect(screen.getByTestId('chat-agent-message-card-follow-up')).toHaveTextContent('From chat peer');
    expect(screen.getAllByText(brief)).toHaveLength(2);
  });

  it('says that the chat could not be loaded over the messages it has', () => {
    show({ messages: messages('m1'), loadState: { type: 'error', error: new Error('boom') } });
    expect(screen.getByTestId('stub-steps')).toHaveTextContent('m1');
    expect(screen.getByTestId('chat-tool-delegate-task-empty-task_kid')).toHaveTextContent("Couldn't load");
  });

  it('says nothing about earlier messages when they all fit', () => {
    show({ messages: messages('m1') });
    expect(screen.queryByTestId('chat-tool-delegate-task-open-full-task_kid')).toBeNull();
  });

  it('shows no gate card: a child’s request is answered above the parent’s composer', () => {
    show({ pendingToolIds: new Set(['tu-1']) });

    expect(screen.queryByTestId('chat-permission-gate')).toBeNull();
    expect(screen.queryByTestId('chat-tool-delegate-task-gate-task_kid')).toBeNull();
  });
});

it('opens the final failure in the delegated transcript', () => {
  show({ messages: [user('Run checks'), assistant([bash('first', 'ls', failed), bash('last', 'pwd', failed)])] });
  expect(screen.getByTestId('chat-row-first-toggle')).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByTestId('chat-row-last-toggle')).toHaveAttribute('aria-expanded', 'true');
});

it('shows only three live steps and reveals prior steps on request', async () => {
  const page = vi.fn(async () => true);
  show(
    {
      messages: [
        user('Run checks'),
        assistant([bash('one', 'ls')], 'a1'),
        assistant([bash('two', 'pwd')], 'a2'),
        assistant([bash('three', 'date')], 'a3'),
        assistant([bash('four', 'whoami')], 'a4'),
      ],
      hasEarlier: true,
      loadEarlier: page,
    },
    undefined,
    'going',
  );
  expect(screen.queryByTestId('chat-row-one-toggle')).toBeNull();
  for (const id of ['two', 'three', 'four']) expect(screen.getByTestId(`chat-row-${id}-toggle`)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Earlier steps' }));
  expect(page).toHaveBeenCalledOnce();
  expect(screen.getByTestId('chat-row-one-toggle')).toBeInTheDocument();
});

it('commits child stream updates without rendering the parent again', () => {
  const parentRendered = vi.fn();
  const childCommitted = vi.fn();
  const initial: TaskChatView = {
    messages: [assistant([bash('cmd', 'ls')], 'command')],
    hiddenCount: 0,
    loadState: { type: 'ready' },
    pendingToolIds: new Set(),
    state: createChatThreadState('kid'),
    world: { runs: false, tasks: null, live: true },
  };
  view.mockReturnValue(initial);
  function Parent() {
    parentRendered();
    return (
      <TurnFixture rootId="delegated-stream" messages={[]}>
        <TooltipProvider>
          <Profiler id="child" onRender={childCommitted}>
            <TaskChatSteps chatId="kid" taskId="task_kid" messageId="parent" toolCallId="tu-1" outcome="going" />
          </Profiler>
        </TooltipProvider>
      </TurnFixture>
    );
  }
  render(<Parent />);
  const parentBefore = parentRendered.mock.calls.length;
  const childBefore = childCommitted.mock.calls.length;
  for (let frame = 1; frame <= 8; frame++) {
    act(() => {
      view.mockReturnValue({
        ...initial,
        messages: [...initial.messages, assistant([{ type: 'text', text: `stream frame ${frame}` }], 'stream')],
      });
      listeners.forEach((listen) => listen());
    });
  }
  expect(screen.getByText('stream frame 8')).toBeInTheDocument();
  expect(parentRendered).toHaveBeenCalledTimes(parentBefore);
  expect(childCommitted.mock.calls.length - childBefore).toBeGreaterThanOrEqual(8);
});

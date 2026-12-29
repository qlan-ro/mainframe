import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, fireEvent, screen, waitFor } from '@testing-library/react';
import type { Chat } from '@qlan-ro/mainframe-types';

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('expo-router', () => ({ router: { push: vi.fn() } }));
vi.mock('../../../lib/api', () => ({
  ApiRequestError: class extends Error {
    constructor(
      message: string,
      readonly details: unknown[] = [],
      readonly status = 0,
    ) {
      super(message);
    }
  },
  cancelDelegatedTask: vi.fn().mockResolvedValue(undefined),
  cancelAgentOutboxEntry: vi.fn().mockResolvedValue(undefined),
  retryAgentOutboxEntry: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../../store/toast', () => ({ showToast: vi.fn() }));

import { router } from 'expo-router';
import { ApiRequestError, cancelAgentOutboxEntry, cancelDelegatedTask, retryAgentOutboxEntry } from '../../../lib/api';
import { showToast } from '../../../store/toast';
import { useChatsStore } from '../../../store/chats';
import { ActiveTasksStrip } from '../ActiveTasksStrip';
import { AgentOutboxChip } from '../AgentOutboxChip';
import { TaskFooter } from '../AgentFooter';

function task(id: string, status: string, extra: Record<string, unknown> = {}): Chat {
  return {
    id,
    title: `Task ${id}`,
    updatedAt: '2026-10-20T12:00:00Z',
    parentChatId: 'parent',
    createdByChatId: 'parent',
    delegation: { taskId: `task-${id}`, role: 'review', status },
    ...extra,
  } as unknown as Chat;
}

beforeEach(() => {
  vi.clearAllMocks();
  useChatsStore.setState({ chats: [] });
});

describe('ActiveTasksStrip', () => {
  it.each([
    ['a chat that delegated nothing', [{ id: 'parent' } as unknown as Chat]],
    ['a chat whose tasks all finished', [task('a', 'completed'), task('b', 'failed'), task('c', 'cancelled')]],
  ])('renders nothing for %s', (_name, chats) => {
    useChatsStore.setState({ chats });
    const { queryByTestId } = render(<ActiveTasksStrip chatId="parent" />);
    expect(queryByTestId('chat-tasks-strip')).toBeNull();
  });

  it('starts folded to a summary of open work only', () => {
    useChatsStore.setState({
      chats: [task('a', 'running'), task('b', 'running', { delegatedWaiting: true }), task('done', 'completed')],
    });
    const { getByTestId, queryByText } = render(<ActiveTasksStrip chatId="parent" />);
    expect(getByTestId('chat-tasks-summary').textContent).toBe('1 task running · 1 waiting');
    expect(getByTestId('chat-tasks-toggle').getAttribute('aria-expanded')).toBe('false');
    expect(queryByText('Task a')).toBeNull();
  });

  it('expands to the open tasks, marks the one waiting for you, and leaves finished and orphaned tasks out', () => {
    useChatsStore.setState({
      chats: [
        task('review', 'running', { displayStatus: 'waiting' }),
        task('build', 'running'),
        task('done', 'completed'),
        task('orphan', 'running', { parentChatId: undefined }),
      ],
    });
    const { getByTestId, getByText, queryByText } = render(<ActiveTasksStrip chatId="parent" />);
    fireEvent.click(getByTestId('chat-tasks-toggle'));

    expect(getByTestId('chat-tasks-toggle').getAttribute('aria-expanded')).toBe('true');
    expect(getByTestId('active-task-row-task-review').textContent).toContain('waiting for you');
    expect(getByTestId('active-task-row-task-build').textContent).toContain('running');
    expect(getByText('Task build')).toBeTruthy();
    expect(queryByText('Task done')).toBeNull();
    expect(queryByText('Task orphan')).toBeNull();
  });

  it.each([
    [{ isRunning: true }, '1 task running'],
    [{ displayStatus: 'waiting' }, '1 task waiting'],
  ])('keeps a finished task that resumed work', (extra, summary) => {
    useChatsStore.setState({ chats: [task('review', 'completed', extra)] });
    const { getByTestId } = render(<ActiveTasksStrip chatId="parent" />);
    expect(getByTestId('chat-tasks-summary').textContent).toBe(summary);
  });

  it('opens the task chat when its row is tapped', () => {
    useChatsStore.setState({ chats: [task('a', 'running')] });
    const { getByTestId } = render(<ActiveTasksStrip chatId="parent" />);
    fireEvent.click(getByTestId('chat-tasks-toggle'));
    fireEvent.click(getByTestId('active-task-row-task-a'));

    expect(router.push).toHaveBeenCalledWith('/chat/a');
  });

  it('opens every task, finished ones included, in the sheet and cancels from there', async () => {
    useChatsStore.setState({ chats: [task('a', 'running'), task('b', 'completed')] });
    const { getByTestId, queryByTestId } = render(<ActiveTasksStrip chatId="parent" />);
    fireEvent.click(getByTestId('chat-tasks-toggle'));
    fireEvent.click(getByTestId('chat-tasks-all'));

    expect(getByTestId('delegated-task-row-task-b')).toBeTruthy();
    expect(queryByTestId('delegated-task-cancel-task-b')).toBeNull();
    fireEvent.click(getByTestId('delegated-task-cancel-task-a'));
    await waitFor(() => expect(cancelDelegatedTask).toHaveBeenCalledWith('parent', 'task-a'));
  });

  it.each([
    ['had already finished', new ApiRequestError('gone', [], 404), 'That task already finished'],
    ['could not be cancelled', new Error('offline'), 'Could not cancel the task. Try again.'],
  ])('tells the user when the task %s', async (_name, error, message) => {
    vi.mocked(cancelDelegatedTask).mockRejectedValueOnce(error);
    useChatsStore.setState({ chats: [task('a', 'running')] });
    const { getByTestId } = render(<ActiveTasksStrip chatId="parent" />);
    fireEvent.click(getByTestId('chat-tasks-toggle'));
    fireEvent.click(getByTestId('chat-tasks-all'));
    fireEvent.click(getByTestId('delegated-task-cancel-task-a'));

    await waitFor(() => expect(showToast).toHaveBeenCalledWith(message));
  });
});

describe('AgentOutboxChip', () => {
  const withOutbox = (entries: unknown[]) =>
    useChatsStore.setState({
      chats: [
        { id: 'c1', agentOutbox: entries } as unknown as Chat,
        { id: 'sender', title: 'Planner' } as unknown as Chat,
      ],
    });
  const result = (id: string, delivery?: string) => ({
    entryId: id,
    fromChatId: 'sender',
    preview: `Result ${id}`,
    systemOriginated: true,
    delivery,
  });

  it('renders nothing for task results the daemon delivers on its own', () => {
    withOutbox([result('r1'), result('r2', 'delivering')]);
    const { queryByTestId } = render(<AgentOutboxChip chatId="c1" />);
    expect(queryByTestId('chat-agent-outbox')).toBeNull();
  });

  it('folds held messages to one line and lists them, cancellable, on expand', async () => {
    withOutbox([
      { entryId: 'ob1', fromChatId: 'sender', preview: 'Please review' },
      { entryId: 'ob2', fromChatId: 'sender', preview: 'Also this' },
      result('r1'),
    ]);
    const { getByTestId, getByText, queryByText } = render(<AgentOutboxChip chatId="c1" />);

    expect(getByText('2 messages from "Planner" after this turn')).toBeTruthy();
    expect(queryByText('Please review')).toBeNull();
    fireEvent.click(getByTestId('chat-agent-outbox-toggle'));
    expect(getByText('Please review')).toBeTruthy();
    expect(queryByText('Result r1')).toBeNull();
    fireEvent.click(getByTestId('chat-agent-outbox-dismiss-ob1'));

    await waitFor(() => expect(cancelAgentOutboxEntry).toHaveBeenCalledWith('c1', 'ob1'));
  });

  it.each([
    ['was already sent', new ApiRequestError('gone', [], 404), 'That message was already sent'],
    ['could not be cancelled', new Error('offline'), 'Could not cancel the message. Try again.'],
  ])('tells the user when a held message %s', async (_name, error, message) => {
    vi.mocked(cancelAgentOutboxEntry).mockRejectedValueOnce(error);
    withOutbox([{ entryId: 'ob1', fromChatId: 'sender', preview: 'Please review' }]);
    const { getByTestId } = render(<AgentOutboxChip chatId="c1" />);
    fireEvent.click(getByTestId('chat-agent-outbox-toggle'));
    fireEvent.click(getByTestId('chat-agent-outbox-dismiss-ob1'));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith(message));
  });

  it('keeps a stalled task result visible with a retry', async () => {
    withOutbox([result('r1', 'stalled')]);
    const { getByTestId, getByText } = render(<AgentOutboxChip chatId="c1" />);

    expect(getByText('Result r1')).toBeTruthy();
    fireEvent.click(getByTestId('chat-agent-outbox-retry-r1'));
    await waitFor(() => expect(retryAgentOutboxEntry).toHaveBeenCalledWith('c1', 'r1'));
  });

  it('says a retried result is still queued on a conflict', async () => {
    vi.mocked(retryAgentOutboxEntry).mockRejectedValueOnce(new ApiRequestError('Conflict', [], 409));
    withOutbox([result('r1', 'stalled')]);
    const { getByTestId } = render(<AgentOutboxChip chatId="c1" />);
    fireEvent.click(getByTestId('chat-agent-outbox-retry-r1'));

    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Task result is still queued'));
  });

  it('folds 11 stalled results into a bounded tray with a retry and hide per result, beside held messages', async () => {
    const stalled = Array.from({ length: 11 }, (_, i) => result(`r${i}`, 'stalled'));
    withOutbox([...stalled, { entryId: 'ob1', fromChatId: 'sender', preview: 'Please review' }]);
    const { getByRole, getByTestId, getByText, queryByText } = render(<AgentOutboxChip chatId="c1" />);

    expect(getByText('11 task results not delivered')).toBeTruthy();
    expect(getByText('1 message from "Planner" after this turn')).toBeTruthy();
    expect(queryByText('Result r0')).toBeNull();

    fireEvent.click(getByRole('button', { name: 'Show 11 undelivered task results' }));
    const list = getByTestId('chat-agent-outbox-stalled-list');
    expect(list.style.maxHeight).toBe('176px');
    expect(list.querySelectorAll('[data-testid^="chat-agent-outbox-retry-"]')).toHaveLength(11);
    fireEvent.click(getByRole('button', { name: 'Retry delivering Result r7' }));
    await waitFor(() => expect(retryAgentOutboxEntry).toHaveBeenCalledWith('c1', 'r7'));

    fireEvent.click(getByRole('button', { name: 'Hide the notice for Result r3' }));
    expect(getByText('10 task results not delivered')).toBeTruthy();
    expect(queryByText('Result r3')).toBeNull();
  });

  it('hides a stalled result the user dismisses', () => {
    withOutbox([result('r1', 'stalled')]);
    const { getByTestId, queryByTestId } = render(<AgentOutboxChip chatId="c1" />);
    fireEvent.click(getByTestId('chat-agent-outbox-hide-r1'));
    expect(queryByTestId('chat-agent-outbox')).toBeNull();
  });
});

describe('TaskFooter', () => {
  it('says who leads the task, and stops it while it runs', async () => {
    const { rerender } = render(<TaskFooter chat={task('a', 'running')} />);
    expect(screen.getByText('Read-only. The main agent leads it.')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Stop Task a' }));
    expect(screen.getByRole('button', { name: 'Stop Task a' })).toBeDisabled();
    await waitFor(() => expect(cancelDelegatedTask).toHaveBeenCalledWith('parent', 'task-a'));

    rerender(<TaskFooter chat={task('a', 'completed')} />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});

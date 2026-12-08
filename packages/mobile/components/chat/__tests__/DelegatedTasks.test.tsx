import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import type { Chat } from '@qlan-ro/mainframe-types';

vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('lucide-react-native', () => {
  const Icon = ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID });
  return { X: Icon, Check: Icon, ChevronRight: Icon, ListChecks: Icon, Bot: Icon };
});
vi.mock('expo-router', () => ({ router: { push: vi.fn() } }));
vi.mock('../../../lib/api', () => ({
  cancelDelegatedTask: vi.fn().mockResolvedValue(undefined),
  cancelAgentOutboxEntry: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../../store/toast', () => ({ showToast: vi.fn() }));

import { router } from 'expo-router';
import { cancelAgentOutboxEntry, cancelDelegatedTask } from '../../../lib/api';
import { showToast } from '../../../store/toast';
import { useChatsStore } from '../../../store/chats';
import { DelegatedTasksBar } from '../DelegatedTasksBar';
import { AgentOutboxChip, outboxHeadline } from '../AgentOutboxChip';
import { ReadOnlyFooter } from '../ReadOnlyFooter';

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

describe('DelegatedTasksBar', () => {
  it('renders nothing for a chat that delegated no tasks', () => {
    useChatsStore.setState({ chats: [{ id: 'parent' } as unknown as Chat] });
    const { queryByTestId } = render(<DelegatedTasksBar chatId="parent" />);
    expect(queryByTestId('chat-tasks-bar')).toBeNull();
  });

  it('summarizes running and waiting tasks', () => {
    useChatsStore.setState({ chats: [task('a', 'running'), task('b', 'running', { delegatedWaiting: true })] });
    const { getByTestId } = render(<DelegatedTasksBar chatId="parent" />);
    expect(getByTestId('chat-tasks-bar').textContent).toBe('1 task running · 1 waiting');
  });

  it('shows a live gate in the bar and sheet and leaves orphans out', () => {
    useChatsStore.setState({
      chats: [
        task('review', 'running', { displayStatus: 'waiting' }),
        task('orphan', 'running', { parentChatId: undefined }),
      ],
    });
    const { getByTestId, getByText, queryByText } = render(<DelegatedTasksBar chatId="parent" />);
    expect(getByTestId('chat-tasks-bar').textContent).toBe('1 task waiting');
    fireEvent.click(getByTestId('chat-tasks-bar'));
    expect(getByText('waiting for you')).toBeTruthy();
    expect(queryByText('Task orphan')).toBeNull();
  });

  it.each([
    [{ isRunning: true }, '1 task running', 'running'],
    [{ displayStatus: 'waiting' }, '1 task waiting', 'waiting for you'],
  ])('shows activity after task completion without a cancel action', (extra, summary, note) => {
    useChatsStore.setState({ chats: [task('review', 'completed', extra)] });
    const { getByTestId, getByText, queryByText } = render(<DelegatedTasksBar chatId="parent" />);
    expect(getByTestId('chat-tasks-bar').textContent).toBe(summary);
    fireEvent.click(getByTestId('chat-tasks-bar'));
    expect(getByText(note)).toBeTruthy();
    expect(queryByText('Cancel')).toBeNull();
  });

  it('cancels a running task from the sheet, and offers no cancel for a finished one', async () => {
    useChatsStore.setState({ chats: [task('a', 'running'), task('b', 'completed')] });
    const { getByTestId, queryByTestId } = render(<DelegatedTasksBar chatId="parent" />);
    fireEvent.click(getByTestId('chat-tasks-bar'));

    expect(queryByTestId('delegated-task-cancel-task-b')).toBeNull();
    fireEvent.click(getByTestId('delegated-task-cancel-task-a'));

    await waitFor(() => expect(cancelDelegatedTask).toHaveBeenCalledWith('parent', 'task-a'));
  });

  it('tells the user when the task had already finished', async () => {
    vi.mocked(cancelDelegatedTask).mockRejectedValueOnce(new Error('HTTP 404'));
    useChatsStore.setState({ chats: [task('a', 'running')] });
    const { getByTestId } = render(<DelegatedTasksBar chatId="parent" />);
    fireEvent.click(getByTestId('chat-tasks-bar'));
    fireEvent.click(getByTestId('delegated-task-cancel-task-a'));

    await waitFor(() => expect(showToast).toHaveBeenCalledWith('That task already finished'));
  });

  it('opens the task chat when its row is tapped', () => {
    useChatsStore.setState({ chats: [task('a', 'running')] });
    const { getByTestId } = render(<DelegatedTasksBar chatId="parent" />);
    fireEvent.click(getByTestId('chat-tasks-bar'));
    fireEvent.click(getByTestId('delegated-task-row-task-a'));

    expect(router.push).toHaveBeenCalledWith('/chat/a');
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

  it('renders nothing without held messages', () => {
    withOutbox([]);
    const { queryByTestId } = render(<AgentOutboxChip chatId="c1" />);
    expect(queryByTestId('chat-agent-outbox')).toBeNull();
  });

  it('shows the held message and dismisses it through the outbox route', async () => {
    withOutbox([{ entryId: 'ob1', fromChatId: 'sender', preview: 'Please review' }]);
    const { getByTestId, getByText } = render(<AgentOutboxChip chatId="c1" />);

    expect(getByText('1 message from "Planner" after this turn')).toBeTruthy();
    expect(getByText('Please review')).toBeTruthy();
    fireEvent.click(getByTestId('chat-agent-outbox-dismiss-ob1'));

    await waitFor(() => expect(cancelAgentOutboxEntry).toHaveBeenCalledWith('c1', 'ob1'));
  });

  it('words several senders by count', () => {
    expect(
      outboxHeadline(
        [
          { entryId: '1', fromChatId: 'a', preview: '' },
          { entryId: '2', fromChatId: 'b', preview: '' },
        ],
        () => 'x',
      ),
    ).toBe('2 messages from 2 chats after this turn');
  });
});

describe('ReadOnlyFooter', () => {
  it('explains why a task chat has no composer', () => {
    const { getByTestId } = render(<ReadOnlyFooter />);
    expect(getByTestId('chat-read-only-note').textContent).toContain('read-only');
  });
});

import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';

vi.mock('../../store/toast', () => ({ showToast: vi.fn() }));
vi.mock('../../store/servers', async () => {
  const { create } = await import('zustand');
  return { useServersStore: create<{ activeId: string | null }>(() => ({ activeId: null })) };
});

import { showToast } from '../../store/toast';
import { useChatsStore } from '../../store/chats';
import { useServersStore } from '../../store/servers';
import { useTaskResultToasts } from '../useTaskResultToasts';

function task(id: string, status: string, parentChatId = 'parent'): Chat {
  return {
    id,
    title: `Task ${id}`,
    updatedAt: '2026-10-20T12:00:00Z',
    parentChatId,
    createdByChatId: parentChatId,
    delegation: { taskId: `task-${id}`, role: 'review', status },
  } as unknown as Chat;
}

const setChats = (chats: Chat[]) => act(() => useChatsStore.setState({ chats, chatsLoaded: true }));

beforeEach(() => {
  vi.clearAllMocks();
  useServersStore.setState({ activeId: 'server-a' });
  useChatsStore.setState({ chats: [], chatsLoaded: false });
});

it('stays quiet about tasks that finished before the chat opened', () => {
  setChats(Array.from({ length: 11 }, (_, i) => task(`old${i}`, 'completed')));
  renderHook(() => useTaskResultToasts('parent', true));
  setChats([...useChatsStore.getState().chats, task('new', 'running')]);
  expect(showToast).not.toHaveBeenCalled();
});

it('waits for the chat list before taking the baseline', () => {
  renderHook(() => useTaskResultToasts('parent', true));
  setChats([task('old', 'completed')]);
  expect(showToast).not.toHaveBeenCalled();
});

it.each([
  ['completed', '"Task a" · Done'],
  ['failed', '"Task a" · Failed'],
  ['cancelled', '"Task a" · Stopped'],
])('announces a task of this chat that ends %s once', (status, message) => {
  setChats([task('a', 'running')]);
  renderHook(() => useTaskResultToasts('parent', true));
  setChats([task('a', status)]);
  setChats([task('a', status)]);
  expect(showToast).toHaveBeenCalledTimes(1);
  expect(showToast).toHaveBeenCalledWith(message);
});

it('counts tasks that end together and ignores other chats', () => {
  setChats([task('a', 'running'), task('b', 'running'), task('x', 'running', 'other')]);
  renderHook(() => useTaskResultToasts('parent', true));
  setChats([task('a', 'completed'), task('b', 'failed'), task('x', 'completed', 'other')]);
  expect(showToast).toHaveBeenCalledTimes(1);
  expect(showToast).toHaveBeenCalledWith('2 delegated tasks finished');
});

it('takes a fresh baseline after a server switch', () => {
  setChats([task('a', 'running')]);
  renderHook(() => useTaskResultToasts('parent', true));
  act(() => {
    useServersStore.setState({ activeId: 'server-b' });
    useChatsStore.setState({ chats: [], chatsLoaded: false });
  });
  setChats([task('a', 'completed')]);
  expect(showToast).not.toHaveBeenCalled();
});

it('stays quiet about a task that finished in another chat before switching to it', () => {
  setChats([task('a', 'running'), task('b', 'running', 'other')]);
  const view = renderHook(({ id }) => useTaskResultToasts(id, true), { initialProps: { id: 'parent' } });
  setChats([task('a', 'running'), task('b', 'completed', 'other')]);
  view.rerender({ id: 'other' });
  expect(showToast).not.toHaveBeenCalled();
});

it('stays quiet when a failed first load is followed by a reload that lists finished tasks', () => {
  renderHook(() => useTaskResultToasts('parent', true));
  setChats([]);
  setChats([task('a', 'completed'), task('b', 'failed')]);
  expect(showToast).not.toHaveBeenCalled();
});

it('stays quiet while another screen covers the chat and after it returns, then announces the next finish', () => {
  setChats([task('a', 'running'), task('b', 'running')]);
  const view = renderHook(({ focused }) => useTaskResultToasts('parent', focused), {
    initialProps: { focused: true },
  });
  view.rerender({ focused: false });
  setChats([task('a', 'completed'), task('b', 'running')]);
  expect(showToast).not.toHaveBeenCalled();

  view.rerender({ focused: true });
  expect(showToast).not.toHaveBeenCalled();
  setChats([task('a', 'completed'), task('b', 'completed')]);
  expect(showToast).toHaveBeenCalledExactlyOnceWith('"Task b" · Done');
});

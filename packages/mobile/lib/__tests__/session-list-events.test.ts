import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import { emptyChatsState, useChatsStore } from '../../store/chats';
import { useToastStore } from '../../store/toast';
import { routeEvent } from '../event-router';
import { archiveSessionWithConfirm } from '../archive-session';
import { noteReconnect, refreshChatWindow } from '../chat-window';
import { createSessionListReload } from '../session-list-reload';

const api = vi.hoisted(() => ({
  restoreChat: vi.fn(async (id: string) => ({ id, status: 'active' })),
  archiveChat: vi.fn(async () => ({ worktree: null })),
  discardChat: vi.fn(async () => {}),
  getChats: vi.fn<() => Promise<Chat[]>>(async () => []),
}));
vi.mock('../api', () => api);
const alert = vi.hoisted(() => vi.fn());
vi.mock('react-native', async (original) => ({ ...(await original<object>()), Alert: { alert } }));
vi.mock('../../store/servers', () => ({ useServersStore: { getState: () => ({ activeId: 'orchard' }) } }));

const parent = { id: 'orchard', status: 'active' } as Chat;
const temporary = { id: 'draft', temporary: true } as Chat;

beforeEach(() => {
  vi.clearAllMocks();
  useChatsStore.setState(emptyChatsState());
});
afterEach(() => vi.useRealTimers());

it('keeps the archived parent loaded during the request and its end event', () => {
  useChatsStore.getState().setChats([parent]);
  archiveSessionWithConfirm(parent, vi.fn());
  routeEvent({ type: 'chat.ended', chatId: parent.id } as never);
  expect(api.archiveChat).toHaveBeenCalledWith(parent.id, false);
  expect(useChatsStore.getState().chats).toEqual([{ ...parent, status: 'archived' }]);
});

it('undo restores the archived session on its worker', async () => {
  useChatsStore.getState().setChats([parent]);
  archiveSessionWithConfirm(parent, vi.fn());
  await Promise.resolve();
  useToastStore.getState().undo?.();
  await vi.waitFor(() => expect(useChatsStore.getState().chats).toEqual([parent]));
  expect(api.restoreChat).toHaveBeenCalledWith(parent.id);
});

it('restores a session whose archive was refused and shows the daemon reason', async () => {
  const reason = 'The session of chat orchard did not stop, so nothing was archived. Try again.';
  api.archiveChat.mockRejectedValueOnce(new Error(reason));
  useChatsStore.getState().setChats([parent]);
  archiveSessionWithConfirm(parent, vi.fn());
  expect(useChatsStore.getState().chats).toEqual([{ ...parent, status: 'archived' }]);
  await vi.waitFor(() => expect(alert).toHaveBeenCalledWith('Could not archive session', reason));
  expect(useChatsStore.getState().chats).toEqual([parent]);
});

it('discards temporary sessions', async () => {
  useChatsStore.getState().setChats([temporary]);
  archiveSessionWithConfirm(temporary, vi.fn());
  expect(api.discardChat).not.toHaveBeenCalled();
  alert.mock.calls[0]![2][1].onPress();
  await Promise.resolve();
  expect(api.discardChat).toHaveBeenCalledWith(temporary.id);
  expect(api.archiveChat).not.toHaveBeenCalled();
  expect(useChatsStore.getState().chats).toEqual([]);
});

it('clears unread on focus and skips focused and side chats', () => {
  useChatsStore.getState().setChats([parent, { ...temporary, parentChatId: parent.id }]);
  const { focusChat, markUnread } = useChatsStore.getState();
  markUnread(parent.id);
  expect(useChatsStore.getState().unread.has(parent.id)).toBe(true);
  focusChat(parent.id);
  markUnread(parent.id);
  markUnread(temporary.id);
  expect(useChatsStore.getState().unread.size).toBe(0);
});

it('marks what finished or began to wait while the socket was down, once', async () => {
  const running = (id: string): Chat => ({
    ...parent,
    id,
    displayStatus: 'working',
    isRunning: true,
    updatedAt: '2026-12-01T10:00:00.000Z',
  });
  const ended = { displayStatus: 'idle', isRunning: false, updatedAt: '2026-12-01T10:05:00.000Z' } as const;
  const { setChats, focusChat } = useChatsStore.getState();
  setChats(['ended', 'asks', 'open', 'busy'].map(running));
  focusChat('open');
  const now = [
    { ...running('ended'), ...ended },
    { ...running('asks'), displayStatus: 'waiting' as const, isRunning: false },
    { ...running('open'), ...ended },
    running('busy'),
  ];
  api.getChats.mockResolvedValueOnce(now).mockResolvedValueOnce(now);
  noteReconnect();
  await refreshChatWindow();
  expect([...useChatsStore.getState().unread]).toEqual(['ended', 'asks']);

  focusChat('ended');
  focusChat(null);
  await refreshChatWindow();
  expect([...useChatsStore.getState().unread]).toEqual(['asks']);
});

it('reloads automation membership and coalesces events during the 200 ms window', async () => {
  vi.useFakeTimers();
  const automation = { id: 'automation', automationRunId: 'run' } as Chat;
  api.getChats.mockResolvedValue([automation]);
  const reload = createSessionListReload();
  reload.onEvent({ type: 'chat.created', chat: automation });
  reload.onEvent({ type: 'background_task.started' } as never);
  reload.onEvent({ type: 'delegated_task.updated' } as never);
  expect(api.getChats).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(200);
  expect(api.getChats).toHaveBeenCalledTimes(2);
  expect(useChatsStore.getState().listedAutomationIds.has(automation.id)).toBe(true);
  reload.dispose();
});

it('skips notifications for a side chat identified by its parent snapshot', () => {
  useChatsStore.getState().setChats([{ ...parent, sideChatId: temporary.id }]);
  routeEvent({ type: 'chat.notification', chatId: temporary.id, title: 'Done', body: 'Done', level: 'success' });
  expect(useChatsStore.getState().unread.size).toBe(0);
});

it('applies status snapshots without a list request', () => {
  useChatsStore.getState().setChats([parent]);
  const reload = createSessionListReload();
  const event = { type: 'chat.updated', chat: { ...parent, displayStatus: 'waiting' } } as const;
  routeEvent(event);
  reload.onEvent(event);
  expect(useChatsStore.getState().chats[0]?.displayStatus).toBe('waiting');
  expect(api.getChats).not.toHaveBeenCalled();
  reload.dispose();
});

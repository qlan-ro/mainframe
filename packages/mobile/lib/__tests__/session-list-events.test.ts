import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import { emptyChatsState, useChatsStore } from '../../store/chats';
import { routeEvent } from '../event-router';
import { createSessionListReload } from '../session-list-reload';

const api = vi.hoisted(() => ({ getChats: vi.fn<() => Promise<Chat[]>>(async () => []) }));
vi.mock('../api', () => api);
vi.mock('../../store/servers', () => ({ useServersStore: { getState: () => ({ activeId: 'orchard' }) } }));

const parent = { id: 'orchard', status: 'active' } as Chat;
const temporary = { id: 'draft', temporary: true } as Chat;

beforeEach(() => {
  vi.clearAllMocks();
  useChatsStore.setState(emptyChatsState());
});
afterEach(() => vi.useRealTimers());

it('keeps the archived parent loaded after its end event', () => {
  useChatsStore.getState().setChats([parent]);
  routeEvent({ type: 'chat.ended', chatId: parent.id } as never);
  expect(useChatsStore.getState().chats).toEqual([{ ...parent, status: 'archived' }]);
});

it('keeps a chat in its place when another device read it', () => {
  const at = (id: string, updatedAt: string, unreadAt?: string) => ({ ...parent, id, updatedAt, unreadAt }) as Chat;
  useChatsStore
    .getState()
    .setChats([at('new', '2026-12-30T12:00:00Z'), at('old', '2026-12-30T11:00:00Z', '2026-12-30T11:00:00Z')]);
  routeEvent({ type: 'chat.updated', chat: at('old', '2026-12-30T11:00:00Z') });
  expect(useChatsStore.getState().chats.map(({ id, unreadAt }) => [id, unreadAt])).toEqual([
    ['new', undefined],
    ['old', undefined],
  ]);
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

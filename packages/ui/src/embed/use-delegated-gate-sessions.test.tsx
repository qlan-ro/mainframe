// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Chat, DaemonEvent } from '@qlan-ro/mainframe-types';
import { useDelegatedGateSessions } from './use-delegated-gate-sessions';

const { socket, listChats } = vi.hoisted(() => ({
  socket: {
    connected: true,
    onEvent: vi.fn<(handler: (event: DaemonEvent) => void) => () => void>(),
    subscribeConnection: vi.fn<(handler: () => void) => () => void>(),
  },
  listChats: vi.fn<() => Promise<Chat[]>>(),
}));
vi.mock('@/lib/daemon/ws-client', () => ({ daemonWs: socket }));
vi.mock('@/lib/api/chats', () => ({ listChats }));
vi.mock('@/features/sessions/view-model/chat-to-thread-custom', () => ({
  chatToThreadCustom: (chat: Chat) => ({ remoteId: chat.id }),
}));

const chat = (id: string, parentChatId?: string) => ({ id, parentChatId }) as Chat;
const emit = (event: DaemonEvent) => socket.onEvent.mock.lastCall![0](event);
const refresh = () => act(() => vi.advanceTimersByTimeAsync(150));

beforeEach(() => {
  vi.useFakeTimers();
  socket.connected = true;
  socket.onEvent.mockReturnValue(vi.fn());
  socket.subscribeConnection.mockReturnValue(vi.fn());
  listChats.mockResolvedValue([chat('child', 'root'), chat('grandchild', 'child')]);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.resetAllMocks();
});

describe('useDelegatedGateSessions', () => {
  it('ignores unrelated updates and coalesces a burst from descendants', async () => {
    renderHook(() => useDelegatedGateSessions(31415, 'root'));
    await act(async () => {});
    emit({ type: 'chat.updated', chat: chat('unrelated') });
    await refresh();
    expect(listChats).toHaveBeenCalledTimes(1);

    emit({ type: 'chat.ended', chatId: 'grandchild' });
    emit({ type: 'chat.created', chat: chat('new-grandchild', 'child') });
    emit({ type: 'chat.updated', chat: chat('child', 'root') });
    await refresh();
    expect(listChats).toHaveBeenCalledTimes(2);
  });

  it('runs one follow-up when updates arrive during a request', async () => {
    let finish!: (chats: Chat[]) => void;
    listChats.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    renderHook(() => useDelegatedGateSessions(31415, 'root'));
    emit({ type: 'chat.created', chat: chat('new-child', 'root') });
    emit({ type: 'chat.updated', chat: chat('new-child', 'root') });
    await refresh();
    expect(listChats).toHaveBeenCalledTimes(1);

    await act(async () => finish([chat('new-child', 'root')]));
    await refresh();
    await refresh();
    expect(listChats).toHaveBeenCalledTimes(2);
  });

  it('refreshes a delayed initial snapshot after a grandchild gate update', async () => {
    const snapshot = [chat('child', 'root'), chat('grandchild', 'child')];
    let respond!: (chats: Chat[]) => void;
    listChats.mockReturnValueOnce(
      new Promise((resolve) => {
        respond = resolve;
      }),
    );
    listChats.mockResolvedValueOnce([...snapshot, chat('new-child', 'root')]);

    const { result } = renderHook(() => useDelegatedGateSessions(31415, 'root'));
    emit({ type: 'chat.updated', chat: snapshot[1]! });
    await act(async () => respond(snapshot));
    await refresh();

    expect(listChats).toHaveBeenCalledTimes(2);
    expect(result.current.map(({ id }) => id)).toEqual(['child', 'grandchild', 'new-child']);
  });

  it('reloads on reconnect', async () => {
    renderHook(() => useDelegatedGateSessions(31415, 'root'));
    await act(async () => {});
    const connectionChanged = socket.subscribeConnection.mock.lastCall![0];
    socket.connected = false;
    connectionChanged();
    await refresh();
    expect(listChats).toHaveBeenCalledTimes(1);
    socket.connected = true;
    connectionChanged();
    await refresh();
    expect(listChats).toHaveBeenCalledTimes(2);
  });
});

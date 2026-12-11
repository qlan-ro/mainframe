import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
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
const FAMILY = [chat('child', 'root'), chat('grandchild', 'child')];
const updated = (it: Chat): DaemonEvent => ({ type: 'chat.updated', chat: it });

function mount() {
  const { result } = renderHook(() => useDelegatedGateSessions(31415, 'root'));
  const emit = (event: DaemonEvent) => socket.onEvent.mock.lastCall![0](event);
  const connection = (connected: boolean) => {
    socket.connected = connected;
    socket.subscribeConnection.mock.lastCall![0]();
  };
  return { result, emit, connection };
}

/** Lets any scheduled reload run, then checks how often the list was asked for in all. */
async function expectLoads(count: number) {
  await act(() => vi.advanceTimersByTimeAsync(400));
  expect(listChats).toHaveBeenCalledTimes(count);
}

beforeEach(() => {
  vi.useFakeTimers();
  socket.connected = true;
  socket.onEvent.mockReturnValue(vi.fn());
  socket.subscribeConnection.mockReturnValue(vi.fn());
  listChats.mockResolvedValue(FAMILY);
});
afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
});

it('reloads once for a burst from its descendants and once on reconnect, and ignores the rest', async () => {
  const { emit, connection } = mount();
  await expectLoads(1);
  emit(updated(chat('unrelated')));
  await expectLoads(1);

  emit({ type: 'chat.ended', chatId: 'grandchild' });
  emit({ type: 'chat.created', chat: chat('new-grandchild', 'child') });
  emit(updated(FAMILY[0]!));
  await expectLoads(2);

  connection(false);
  await expectLoads(2);
  connection(true);
  await expectLoads(3);
});

it('reloads once more for updates that arrive during a load, even from a grandchild it did not know yet', async () => {
  const replies: ((chats: Chat[]) => void)[] = [];
  const held = () => new Promise<Chat[]>((resolve) => void replies.push(resolve));
  listChats.mockImplementationOnce(held).mockImplementationOnce(held);
  const { result, emit } = mount();
  emit(updated(FAMILY[1]!));
  await expectLoads(1);
  await act(async () => replies[0]!(FAMILY));
  await expectLoads(2);

  listChats.mockResolvedValue([...FAMILY, chat('new-child', 'root')]);
  emit({ type: 'chat.created', chat: chat('new-child', 'root') });
  emit(updated(chat('new-child', 'root')));
  await expectLoads(2);
  await act(async () => replies[1]!(FAMILY));
  await expectLoads(3);
  expect(result.current.map(({ id }) => id)).toEqual(['child', 'grandchild', 'new-child']);
});

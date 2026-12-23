import { beforeEach, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => ({ push: vi.fn(), canDismiss: () => true, dismissAll: vi.fn() }));
const chatsOn = vi.hoisted(() => ({ current: {} as Record<string, string[] | 'offline'> }));
const asked = vi.hoisted(() => [] as string[]);
const alert = vi.hoisted(() => vi.fn());
const switched = vi.hoisted(() => vi.fn(async (_id: string) => {}));
vi.mock('expo-router', () => ({ router: nav }));
vi.mock('react-native', () => ({ Alert: { alert } }));
vi.mock('../auth', () => ({ ensureAuthReady: async () => {} }));
vi.mock('../switch-server', () => ({ switchServer: switched }));
vi.mock('../worker-projects', () => ({
  workerHasChat: async ({ id }: { id: string }, chatId: string) => {
    asked.push(id);
    const chats = chatsOn.current[id];
    if (!chats || chats === 'offline') throw new Error('offline');
    return chats.includes(chatId);
  },
}));
vi.mock('../../store/servers', async () => {
  const { create } = await import('zustand');
  return { useServersStore: create(() => ({})) };
});

import { useChatsStore } from '../../store/chats';
import { useServersStore } from '../../store/servers';
import { openPushedChat } from '../open-push';

beforeEach(() => {
  vi.clearAllMocks();
  asked.length = 0;
  chatsOn.current = { north: ['a'], south: ['b'] };
  useChatsStore.setState({ chats: [] });
  const servers = ['north', 'south'].map((id) => ({ id, label: id, host: id, pairedAt: 1 }));
  useServersStore.setState({ servers, activeId: 'north', disconnected: [] });
});

it('opens a chat of the worker in use without asking the others', async () => {
  await openPushedChat('a');
  expect(asked).toEqual(['north']);
  expect(nav.push).toHaveBeenCalledWith('/chat/a');
  expect(switched).not.toHaveBeenCalled();
});

it('switches to the worker that sent the push before it opens the chat', async () => {
  switched.mockImplementationOnce(async () => void expect(nav.push).not.toHaveBeenCalled());
  await openPushedChat('b');
  expect(switched).toHaveBeenCalledWith('south');
  expect(nav.push).toHaveBeenCalledWith('/chat/b');
});

it('names the worker it can’t reach instead of opening an empty chat', async () => {
  chatsOn.current.south = 'offline';
  await openPushedChat('b');
  expect(nav.push).not.toHaveBeenCalled();
  expect(alert).toHaveBeenCalledWith('Couldn’t open this chat', expect.stringContaining('It may be on south'));
});

it('leaves a worker the person disconnected alone', async () => {
  useServersStore.setState({ disconnected: ['south'] });
  await openPushedChat('b');
  expect(asked).toEqual(['north']);
  expect(alert).toHaveBeenCalledWith('Couldn’t open this chat', 'None of your connected workers has it any more.');
});

it('follows only the last of two taps', async () => {
  await Promise.all([openPushedChat('b'), openPushedChat('a')]);
  expect(nav.push.mock.calls).toEqual([['/chat/a']]);
});

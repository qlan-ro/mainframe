import type { Chat, MovedTo } from '@qlan-ro/mainframe-types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => ({ push: vi.fn(), navigate: vi.fn(), canDismiss: () => true, dismissAll: vi.fn() }));
const chatsOn = vi.hoisted(() => ({ current: {} as Record<string, string[] | 'offline'> }));
const asked = vi.hoisted(() => [] as string[]);
const alert = vi.hoisted(() => vi.fn());
const switched = vi.hoisted(() => vi.fn(async (_id: string) => {}));
vi.mock('expo-router', () => ({ router: nav }));
const platform = vi.hoisted(() => ({ OS: 'ios', Version: 0 }));
vi.mock('react-native', () => ({ Alert: { alert }, Platform: platform }));
vi.mock('../auth', () => ({ ensureAuthReady: async () => {} }));
vi.mock('../switch-server', () => ({ switchServer: switched }));
const identities = vi.hoisted(() => ({ current: {} as Record<string, string> }));
vi.mock('../worker-projects', () => ({
  workerIdentity: async ({ id }: { id: string }) => {
    asked.push(`${id}?`);
    const workerId = identities.current[id];
    if (!workerId) throw new Error('offline');
    const { servers } = useServersStore.getState();
    useServersStore.setState({ servers: servers.map((s) => (s.id === id ? { ...s, workerId } : s)) });
    return workerId;
  },
  workerHas: async ({ id }: { id: string }, what: string, target: string) => {
    asked.push(id);
    const chats = chatsOn.current[id];
    if (!chats || chats === 'offline') throw new Error('offline');
    return chats.includes(what === 'chat' ? target : `run ${target}`);
  },
}));
vi.mock('../../store/servers', async () => {
  const { create } = await import('zustand');
  return { useServersStore: create(() => ({})) };
});

import { useChatsStore } from '../../store/chats';
import { useServersStore } from '../../store/servers';
import { followMove, openPushedChat, openPushedRun, openPushedSessions } from '../open-push';

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(platform, { OS: 'ios', Version: 0 });
  categories.clear();
  delivered.length = 0;
  asked.length = 0;
  identities.current = {};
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

it('opens the list of the worker several sessions ended on', async () => {
  identities.current = { south: 'w-south' };
  await openPushedSessions('w-south');
  expect(switched).toHaveBeenCalledWith('south');
  expect(nav.navigate).toHaveBeenCalledWith('/(tabs)/sessions');
});

it('opens a failed run on the worker that has it', async () => {
  chatsOn.current.south = ['run r'];
  await openPushedRun('r');
  expect(switched).toHaveBeenCalledWith('south');
  expect(nav.push.mock.calls).toEqual([['/run/r']]);
  await openPushedRun('gone');
  expect(alert).toHaveBeenCalledWith('Couldn’t open this run', 'None of your connected workers has it any more.');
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

const know = (ids: Record<string, string>) =>
  useServersStore.setState(({ servers }) => ({ servers: servers.map((s) => ({ ...s, workerId: ids[s.id] })) }));
function sameChatOnBothWorkers() {
  chatsOn.current = { north: ['a'], south: ['a'] };
  useChatsStore.setState({ chats: [{ id: 'a' } as Chat] });
}

describe('a push that names its worker', () => {
  beforeEach(sameChatOnBothWorkers);
  it('opens that worker’s copy at once, although the worker in use has the same chat', async () => {
    know({ north: 'w-north', south: 'w-south' });
    await openPushedChat('a', 'w-south');
    expect(asked).toEqual([]);
    expect(switched).toHaveBeenCalledWith('south');
    expect(nav.push).toHaveBeenCalledWith('/chat/a');
  });

  it.each<[string, string, Partial<ReturnType<typeof useServersStore.getState>>]>([
    ['the one in use', 'south', { activeId: 'south' }],
    ['one that isn’t disconnected', 'south', { activeId: null, disconnected: ['newer'] }],
    ['the one paired last', 'newer', { activeId: null }],
  ])('opens %s of several addresses of that worker', async (_, id, state) => {
    know({ north: 'w', south: 'w' });
    useServersStore.setState(({ servers: [north, south] }) => ({
      servers: [
        { ...north!, pairedAt: 1 },
        { ...south!, pairedAt: 2 },
        { ...south!, id: 'newer', label: 'newer', pairedAt: 3 },
      ],
      ...state,
    }));
    await openPushedChat('a', 'w');
    expect(alert).not.toHaveBeenCalled();
    expect(switched.mock.calls).toEqual(state.activeId === id ? [] : [[id]]);
  });

  it('asks the workers who they are when it knows none by that name', async () => {
    know({ north: 'w-north' });
    identities.current = { north: 'w-north', south: 'w-south' };
    await openPushedChat('a', 'w-south');
    expect(asked).toEqual(['north?', 'south?']);
    expect(switched).toHaveBeenCalledWith('south');
  });
});

describe('a push from an unavailable worker', () => {
  beforeEach(sameChatOnBothWorkers);
  it('never opens another worker’s copy instead', async () => {
    know({ north: 'w-north' });
    chatsOn.current.south = 'offline';
    await openPushedChat('a', 'w-south');
    expect(nav.push).not.toHaveBeenCalled();
    expect(alert).toHaveBeenCalledWith('Couldn’t open this chat', expect.stringContaining('It may be on south'));
  });

  it.each([
    ['disconnected', () => useServersStore.setState({ disconnected: ['south'] }), 'is disconnected from this phone'],
    ['offline', () => switched.mockRejectedValueOnce(new Error('offline')), 'can’t be reached now'],
  ])('says so when it is %s', async (_, arrange, reason) => {
    know({ north: 'w-north', south: 'w-south' });
    arrange();
    await openPushedChat('a', 'w-south');
    expect(nav.push).not.toHaveBeenCalled();
    expect(alert).toHaveBeenCalledWith('Couldn’t open this chat', expect.stringContaining(`on south, which ${reason}`));
  });
});

describe('an original whose chat went on elsewhere', () => {
  const moved = { to: 'worker:w-south', chatId: 'b' };
  beforeEach(() => {
    identities.current = { north: 'w-north', south: 'w-south' };
  });

  it('opens the chat that stands for it, on its worker', async () => {
    await followMove(moved, () => true);
    expect(switched).toHaveBeenCalledWith('south');
    expect(nav.push.mock.calls).toEqual([['/chat/b']]);
  });

  it.each<[string, MovedTo, () => void]>([
    ['the move isn’t finished', { to: moved.to }, () => undefined],
    ['a project worker has it', { to: 'workspace:w', chatId: 'b' }, () => undefined],
    ['no paired worker goes by that name', { to: 'worker:x', chatId: 'b' }, () => undefined],
    ['its worker is offline', moved, () => (chatsOn.current.south = 'offline')],
    ['its worker is disconnected', moved, () => useServersStore.setState({ disconnected: ['south'] })],
    ['the new chat is gone', moved, () => (chatsOn.current.south = [])],
  ])('stays on it without a word when %s', async (_, to, arrange) => {
    arrange();
    await followMove(to, () => true);
    expect([switched.mock.calls, nav.push.mock.calls, alert.mock.calls]).toEqual([[], [], []]);
  });

  it('leaves the person alone once they went elsewhere', async () => {
    await followMove(moved, () => false);
    await Promise.all([followMove(moved, () => true), openPushedChat('a')]);
    expect(nav.push.mock.calls).toEqual([['/chat/a']]);
  });
});

const categories = vi.hoisted(
  () =>
    new Map<
      string,
      { identifier: string; options: { opensAppToForeground: boolean; isAuthenticationRequired: boolean } }[]
    >(),
);
vi.mock('expo-notifications', () => ({ setNotificationCategoryAsync: categories.set.bind(categories) }));
const delivered = vi.hoisted(() => [] as string[]);
vi.mock('../worker-client', () => ({
  workerClient: async ({ id }: { id: string }) => ({
    http: { apiBase: () => id, requestEmpty: async (_method: string, url: string) => delivered.push(url) },
  }),
}));

it.each([
  { name: 'iOS', OS: 'ios', Version: 18 },
  { name: 'Android 12', OS: 'android', Version: 31 },
])(
  'requires unlock for notice actions on $name and confirms delivery on the sending worker',
  async ({ OS, Version }) => {
    Object.assign(platform, { OS, Version });
    const { registerActions, replyToRequest } = await import('../request-actions');
    await registerActions();
    expect(categories.get('mfReview')?.map((a) => a.identifier)).toEqual(['reject']);
    expect(categories.get('mfCommand')?.map((a) => a.identifier)).toEqual(['allow-once', 'reject']);
    for (const { options } of [...categories.values()].flat()) {
      expect(options.opensAppToForeground).toBe(true);
      if (OS === 'ios') expect(options.isAuthenticationRequired).toBe(true);
    }
    const { useToastStore } = await import('../../store/toast');
    const servers = useServersStore.getState().servers.map((server) => ({ ...server, workerId: 'w' }));
    useServersStore.setState({ servers, activeId: 'south' });
    const data = { workerId: 'w', chatId: 'a', requestId: 'r', kind: 'command', command: 'pwd' };
    await replyToRequest({ categoryIdentifier: 'mfCommand', data, body: 'Wants to run: pwd' }, 'allow-once');
    expect(delivered).toEqual(['south/api/device/request-answer']);
    expect(useToastStore.getState().message).toBe('Allowed once');
  },
);

it('neither offers nor sends notice answers on Android 11', async () => {
  Object.assign(platform, { OS: 'android', Version: 30 });
  const { registerActions, replyToRequest } = await import('../request-actions');
  await registerActions();
  expect(categories.size).toBe(0);
  const data = { workerId: 'w', chatId: 'a', requestId: 'r', kind: 'command', command: 'pwd' };
  const content = { categoryIdentifier: 'mfCommand', data, body: 'Wants to run: pwd' };
  const servers = useServersStore.getState().servers.map((server) => ({ ...server, workerId: 'w' }));
  useServersStore.setState({ servers });
  for (const action of ['allow-once', 'reject'] as const) {
    await expect(replyToRequest(content, action)).rejects.toThrow('Open the session to answer.');
  }
  expect(delivered).toEqual([]);
});

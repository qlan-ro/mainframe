import { beforeEach, expect, it, vi } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';

const h = vi.hoisted(() => ({
  storage: new Map<string, string>(),
  app: { currentState: 'active', listeners: new Set<() => void>() },
  daemon: { connected: true, listeners: new Set<() => void>() },
  markChatRead: vi.fn(async (_id: string, _at: string) => {}),
}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => h.storage.get(key) ?? null,
    setItem: async (key: string, value: string) => void h.storage.set(key, value),
  },
}));
vi.mock('react-native', () => ({
  AppState: {
    get currentState() {
      return h.app.currentState;
    },
    addEventListener: (_: string, listener: () => void) => (h.app.listeners.add(listener), { remove: () => {} }),
  },
}));
vi.mock('../daemon-client', () => ({
  daemonClient: {
    get connected() {
      return h.daemon.connected;
    },
    onConnectionChange: (listener: () => void) => (h.daemon.listeners.add(listener), () => {}),
  },
}));
vi.mock('../api', () => ({ markChatRead: h.markChatRead }));

const AT = '2026-12-01T10:00:00Z';
const told = () => h.markChatRead.mock.calls.map(([id]) => id);

async function start() {
  vi.resetModules();
  const { keepReadState } = await import('../read-state');
  const { readMarks } = await import('../../store/read-marks');
  const { useServersStore, activeServer } = await import('../../store/servers');
  const { useChatsStore, emptyChatsState } = await import('../../store/chats');
  const { listedMobileSessions } = await import('../session-list');
  const switchTo = (activeId: string) => {
    useServersStore.setState({ activeId, servers: ['a', 'b'].map((id) => ({ id, label: id, host: id, pairedAt: 1 })) });
    useChatsStore.setState(emptyChatsState());
  };
  switchTo('a');
  keepReadState();
  const failed = (id: string) =>
    ({ id, failedAt: AT, unreadAt: AT, updatedAt: AT, createdAt: AT, status: 'active' }) as Chat;
  const unread = () =>
    listedMobileSessions(useChatsStore.getState().chats, new Set(), readMarks(activeServer()))
      .filter(({ custom }) => 'unread' in custom && custom.unread)
      .map(({ id }) => id);
  return { switchTo, chats: useChatsStore.getState, failed, unread };
}

beforeEach(() => {
  h.storage.clear();
  h.app.listeners.clear();
  h.daemon.listeners.clear();
  h.app.currentState = 'active';
  h.daemon.connected = true;
  h.markChatRead.mockClear();
});

it('tells the worker what is read here, and says it again after a restart until the worker knows', async () => {
  const phone = await start();
  phone.chats().setChats([phone.failed('tests'), phone.failed('other')]);
  expect(phone.unread()).toEqual(['tests', 'other']);
  phone.chats().focusChat('tests');
  expect(told()).toEqual(['tests']);
  expect(phone.unread()).toEqual(['other']);
  phone.switchTo('b');
  phone.chats().setChats([phone.failed('tests')]);
  expect(phone.unread()).toEqual(['tests']);
  await vi.waitFor(() => expect(h.storage.get('seen-session-failures')).toContain('tests'));

  const again = await start();
  h.markChatRead.mockClear();
  await vi.waitFor(() => {
    again.chats().setChats([again.failed('tests'), again.failed('other')]);
    expect(told()).toContain('tests');
  });
  expect(told()).not.toContain('other');
});

it('reads the open session only while the app is in front and connected', async () => {
  const phone = await start();
  h.app.currentState = 'background';
  phone.chats().focusChat('tests');
  phone.chats().setChats([phone.failed('tests')]);
  h.app.currentState = 'active';
  h.daemon.connected = false;
  h.app.listeners.forEach((listener) => listener());
  expect(told()).toEqual([]);
  h.daemon.connected = true;
  h.daemon.listeners.forEach((listener) => listener());
  expect(told()).toEqual(['tests']);
});

it('reads a bot’s answer with the open session that asked for it, and no other', async () => {
  const phone = await start();
  phone.chats().setChats([
    { ...phone.failed('answer'), askedByChatId: 'asker' },
    { ...phone.failed('elsewhere'), askedByChatId: 'other' },
  ]);
  expect(told()).toEqual([]);
  phone.chats().focusChat('asker');
  expect(told()).toEqual(['answer']);
});

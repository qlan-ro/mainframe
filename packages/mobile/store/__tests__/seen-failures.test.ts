import { expect, it, vi } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';

const storage = vi.hoisted(() => new Map<string, string>());
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => storage.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      storage.set(key, value);
    },
  },
}));

async function start() {
  const { seenFailures } = await import('../seen-failures');
  const { useServersStore, activeServer } = await import('../servers');
  const { useChatsStore, emptyChatsState } = await import('../chats');
  const switchTo = (activeId: string) => {
    useServersStore.setState({ activeId, servers: ['a', 'b'].map((id) => ({ id, label: id, host: id, pairedAt: 1 })) });
    useChatsStore.setState(emptyChatsState());
  };
  return { switchTo, store: useChatsStore, seen: () => seenFailures(activeServer()).get('tests') };
}
it('remembers a read failure across worker switches and restart only for its worker', async () => {
  const first = await start();
  first.switchTo('a');
  const failedAt = '2026-12-01T10:00:00Z';
  first.store.getState().setChats([{ id: 'tests', failedAt } as Chat]);
  first.store.getState().focusChat('tests');
  expect(first.seen()).toBe(failedAt);
  first.switchTo('b');
  expect(first.seen()).toBeUndefined();
  first.switchTo('a');
  expect(first.seen()).toBe(failedAt);
  vi.resetModules();
  const next = await start();
  next.switchTo('a');
  await vi.waitFor(() => expect(next.seen()).toBe(failedAt));
});

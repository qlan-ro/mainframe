import { expect, it, vi } from 'vitest';
import { resetBootPrewarm, startBootChatPrewarm } from '../boot-chat-prewarm';
import { chatControllerRegistry } from '../chat-controller-registry';
import { subscribeSelectedChat } from '../selected-chat-activation';

function fixture() {
  let mainThreadId = 'first';
  const calls: string[] = [];
  const listeners = new Set<() => void>();
  const controller = (id: string, remote = true) => ({
    hasRemoteId: () => remote,
    subscribeLive: vi.fn(() => (calls.push(`${id}:live`), () => calls.push(`${id}:unlive`))),
    holdActive: vi.fn(() => (calls.push(`${id}:hold`), () => calls.push(`${id}:release`))),
  });
  const first = controller('first');
  const controllers: Record<string, ReturnType<typeof controller>> = {
    first,
    'first-alias': first,
    second: controller('second'),
    local: controller('local', false),
  };
  return {
    first,
    listeners,
    subscribe: () =>
      subscribeSelectedChat(
        {
          getState: () => ({ mainThreadId }),
          subscribe: (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
          },
        },
        (id) => controllers[id],
      ),
    select: (id: string) => {
      mainThreadId = id;
      listeners.forEach((listener) => listener());
    },
    /** What happened since the last look. */
    take: () => calls.splice(0),
  };
}

const HOLD = ['first:live', 'first:hold'];
const RELEASE = ['first:unlive', 'first:release'];

it('holds the selected session at once, and swaps it in the same tick', () => {
  const { subscribe, select, take, listeners } = fixture();
  const stop = subscribe();
  expect(take()).toEqual(HOLD);
  select('first-alias');
  select('first-alias');
  expect(take()).toEqual([]);
  select('second');
  expect(take()).toEqual([...RELEASE, 'second:live', 'second:hold']);
  // A draft without a daemon chat, or no controller yet: the thread's own runtime activates it.
  select('local');
  expect(take()).toEqual(['second:unlive', 'second:release']);
  select('missing');
  expect(take()).toEqual([]);

  select('first');
  expect(take()).toEqual(HOLD);
  stop();
  stop();
  expect(take()).toEqual(RELEASE);
  expect(listeners.size).toBe(0);
  subscribe()();
  expect(take()).toEqual([...HOLD, ...RELEASE]);
});

it('releases both controllers when the selection changes during acquisition', () => {
  const { first, subscribe, select, take } = fixture();
  const hold = first.holdActive.getMockImplementation()!;
  first.holdActive.mockImplementationOnce(() => {
    select('second');
    return hold();
  });
  subscribe()();
  expect(take().sort()).toEqual(
    [...HOLD, ...RELEASE, 'second:hold', 'second:live', 'second:release', 'second:unlive'].sort(),
  );
});

it('releases the boot guess only after the selection holds the same chat', () => {
  const { first, subscribe, take } = fixture();
  const getOrCreate = vi.spyOn(chatControllerRegistry, 'getOrCreate').mockReturnValue(first as never);
  startBootChatPrewarm(1, 'first');
  expect(take()).toEqual(HOLD);
  const stop = subscribe();
  expect(take()).toEqual([...HOLD, ...RELEASE]);
  stop();
  getOrCreate.mockRestore();
  resetBootPrewarm();
});

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useLastSessionStore } from '@/store/last-session';
import { handOverBootPrewarm, resetBootPrewarm, settleBootPrewarm, startBootChatPrewarm } from '../boot-chat-prewarm';
import { chatControllerRegistry } from '../chat-controller-registry';

const HELD = ['live', 'hold'];
const RELEASED = [...HELD, 'unlive', 'release'];
let calls: string[];
let inUse: boolean;
const controller = {
  isInUse: () => inUse,
  subscribeLive: () => (calls.push('live'), () => calls.push('unlive')),
  holdActive: () => (calls.push('hold'), () => calls.push('release')),
};
const getOrCreate = vi.spyOn(chatControllerRegistry, 'getOrCreate');
const dispose = vi.spyOn(chatControllerRegistry, 'dispose');

beforeEach(() => {
  vi.useFakeTimers();
  calls = [];
  inUse = false;
  getOrCreate.mockReset().mockReturnValue(controller as never);
  dispose.mockReset();
});
afterEach(() => {
  resetBootPrewarm();
  vi.useRealTimers();
});

it('asks at once for the remembered chat, its history first, and for no other while that guess is live', () => {
  useLastSessionStore.setState({ lastSessionId: null });
  startBootChatPrewarm(31415);
  startBootChatPrewarm(31415, '__LOCALID_x');
  expect(getOrCreate).not.toHaveBeenCalled();

  useLastSessionStore.setState({ lastSessionId: 'chat-1' });
  startBootChatPrewarm(31415);
  startBootChatPrewarm(31415);
  startBootChatPrewarm(31415, 'chat-2');
  expect(getOrCreate).toHaveBeenCalledExactlyOnceWith('chat-1', 31415);
  expect(calls).toEqual(HELD);
});

const settle = (opened: string | null, ...listed: string[]) => settleBootPrewarm(opened, new Set(listed));

it.each<[string, () => void, string[], boolean]>([
  ['stays when the router opened that chat', () => settle('chat-1', 'chat-1'), HELD, false],
  ['stays when the selection holds another controller', () => handOverBootPrewarm({}), HELD, false],
  ['is dropped when the chat is gone from the list', () => settle('chat-2', 'chat-2'), RELEASED, true],
  ['is dropped once when nothing was opened', () => [settle(null), settle(null)], RELEASED, true],
  [
    'is released but not disposed when another view holds the chat',
    () => ((inUse = true), settle('chat-2', 'chat-2')),
    RELEASED,
    false,
  ],
  [
    'is released when a listed chat was not the one opened',
    () => settle('chat-2', 'chat-1', 'chat-2'),
    RELEASED,
    false,
  ],
  ['waits 15 s for the list', () => vi.advanceTimersByTime(14_999), HELD, false],
  ['is released when the list never answers', () => vi.advanceTimersByTime(15_000), RELEASED, false],
  ['is released on a daemon switch', resetBootPrewarm, RELEASED, false],
])('the guess %s', (_what, happen, expected, disposed) => {
  startBootChatPrewarm(31415, 'chat-1');
  happen();
  expect(calls).toEqual(expected);
  expect(dispose.mock.calls).toEqual(disposed ? [['chat-1']] : []);

  resetBootPrewarm();
  startBootChatPrewarm(31415, 'chat-1');
  expect(calls).toEqual([...RELEASED, ...HELD]);
});

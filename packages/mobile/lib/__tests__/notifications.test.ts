import { beforeEach, expect, it, vi } from 'vitest';

type Response = { notification: { request: { identifier: string; content: { data: object } } } };
const expo = vi.hoisted(() => ({
  waiting: null as Response | null,
  listener: undefined as ((response: Response) => void) | undefined,
  cleared: vi.fn(),
}));
const open = vi.hoisted(() => vi.fn(async (_chatId: string, _workerId?: string) => {}));
vi.mock('expo-notifications', () => ({
  setNotificationHandler() {},
  addNotificationResponseReceivedListener: (listener: typeof expo.listener) => {
    expo.listener = listener;
    return { remove() {} };
  },
  getLastNotificationResponse: () => expo.waiting,
  clearLastNotificationResponse: expo.cleared,
}));
vi.mock('expo-device', () => ({}));
vi.mock('expo-constants', () => ({ default: {} }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('../api', () => ({}));
vi.mock('../auth', () => ({}));
vi.mock('../open-push', () => ({ openPushedChat: open }));

import { setupNotificationHandlers } from '../notifications';

const tap = (identifier: string, data: object): Response => ({
  notification: { request: { identifier, content: { data } } },
});

beforeEach(() => {
  open.mockClear();
  expo.waiting = null;
});

it('opens the chat of the tap that started the app, once', () => {
  expo.waiting = tap('n1', { chatId: 'a' });
  setupNotificationHandlers();
  expo.listener?.(tap('n1', { chatId: 'a' }));
  expect(open.mock.calls).toEqual([['a', undefined]]);
  expect(expo.cleared).toHaveBeenCalledOnce();
});

it('opens each later tap, and nothing for a push without a chat', () => {
  setupNotificationHandlers();
  expo.listener?.(tap('n2', { runId: 'r' }));
  expo.listener?.(tap('n3', { chatId: 'parent', taskChatId: 'child', workerId: 'w1' }));
  expect(open.mock.calls).toEqual([['child', 'w1']]);
});

import { beforeEach, expect, it, vi } from 'vitest';

type Response = { notification: { request: { identifier: string; content: { data: object } } } };
type Shown = { shouldShowBanner: boolean; shouldPlaySound: boolean };
type Handler = (notification: Response['notification']) => Promise<Shown>;
const expo = vi.hoisted(() => ({
  handle: undefined as Handler | undefined,
  waiting: null as Response | null,
  listener: undefined as ((response: Response) => void) | undefined,
  cleared: vi.fn(),
}));
const open = vi.hoisted(() => vi.fn(async (_chatId: string, _workerId?: string) => {}));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('expo-notifications', () => ({
  setNotificationCategoryAsync: vi.fn(),
  setNotificationHandler: ({ handleNotification }: { handleNotification: Handler }) => {
    expo.handle = handleNotification;
  },
  addNotificationResponseReceivedListener: (listener: typeof expo.listener) => {
    expo.listener = listener;
    return { remove() {} };
  },
  getLastNotificationResponse: () => expo.waiting,
  clearLastNotificationResponse: expo.cleared,
}));
const openRun = vi.hoisted(() => vi.fn(async (_runId: string, _workerId?: string) => {}));
const openList = vi.hoisted(() => vi.fn(async (_workerId?: string) => {}));
vi.mock('../open-push', () => ({ openPushedChat: open, openPushedRun: openRun, openPushedSessions: openList }));
vi.mock('../../store/servers', () => ({ activeServer: () => ({ workerId: 'w1' }) }));

import { useChatsStore } from '../../store/chats';
import { notificationDecision } from '../request-actions';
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

it('opens each later tap: a chat, the list for several sessions, or the run of an automation that failed', () => {
  setupNotificationHandlers();
  expo.listener?.(tap('n2', { type: 'automation_failed', runId: 'r', automationId: 'a', workerId: 'w1' }));
  expo.listener?.(tap('n6', { chatId: 'of-run', runId: 'r' }));
  expo.listener?.(tap('n7', {}));
  expo.listener?.(tap('n3', { chatId: 'parent', taskChatId: 'child', workerId: 'w1' }));
  expect(open.mock.calls).toEqual([
    ['of-run', undefined],
    ['child', 'w1'],
  ]);
  expect(openList).not.toHaveBeenCalled();
  expo.listener?.(tap('n8', { type: 'sessions_ended', workerId: 'w1' }));
  expect(openList.mock.calls).toEqual([['w1']]);
  expect(openRun.mock.calls).toEqual([['r', 'w1']]);
});

it.each<[string, object, boolean]>([
  ['the chat on screen', { chatId: 'a', workerId: 'w1' }, false],
  ['the chat on screen, from a worker that doesn’t say who it is', { chatId: 'a' }, false],
  ['another chat', { chatId: 'b', workerId: 'w1' }, true],
  ['a task of the chat on screen', { chatId: 'a', taskChatId: 'child', workerId: 'w1' }, true],
  ['another worker’s copy of the chat on screen', { chatId: 'a', workerId: 'w2' }, true],
  ['no chat', { runId: 'r' }, true],
])('while a chat is open, decides about a push for %s', async (_, data, shown) => {
  useChatsStore.getState().focusChat('a');
  const { shouldShowBanner, shouldPlaySound } = await expo.handle!(tap('n4', data).notification);
  expect([shouldShowBanner, shouldPlaySound]).toEqual([shown, shown]);
});

it('shows a failed automation without a sound', async () => {
  const shown = await expo.handle!(tap('n8', { type: 'automation_failed', runId: 'r' }).notification);
  expect(shown).toMatchObject({ shouldShowBanner: true, shouldPlaySound: false });
});

it('shows a push for a chat that is no longer on screen', async () => {
  useChatsStore.getState().focusChat('a');
  useChatsStore.getState().focusChat(null);
  expect(await expo.handle!(tap('n5', { chatId: 'a' }).notification)).toMatchObject({ shouldShowBanner: true });
});

it('allows only the complete short command and binds the answer to its worker and request', () => {
  const data = { workerId: 'worker', chatId: 'session', requestId: 'request', kind: 'command', command: 'pnpm test' };
  const content = { body: 'Wants to run: pnpm test', data, categoryIdentifier: 'mfCommand' };
  expect(notificationDecision(content, 'allow-once')).toEqual({
    workerId: 'worker',
    chatId: 'session',
    requestId: 'request',
    command: 'pnpm test',
    action: 'allow-once',
  });
  const outside = { ...content, body: 'Wants to run outside the sandbox: pnpm test' };
  expect(notificationDecision(outside, 'allow-once')).toMatchObject({ command: 'pnpm test' });
  for (const unsafe of [
    { ...content, body: 'Wants to run outside the sandbox: pnpm test…' },
    { ...content, body: 'Wants to run outside: pnpm test' },
    { ...content, categoryIdentifier: 'mfReview' },
    { ...content, body: 'Wants to run: pnpm' },
    { ...content, body: 'pnpm test' },
    { ...content, body: 'Wants to run: pnpm test…' },
    { ...content, body: `Wants to run: ${'a'.repeat(81)}`, data: { ...data, command: 'a'.repeat(81) } },
    { ...content, data: { ...data, kind: 'edit' } },
    { ...content, data: { ...data, requestId: '' } },
  ]) {
    expect(notificationDecision(unsafe, 'allow-once')).toBeUndefined();
  }
  expect(notificationDecision({ ...content, categoryIdentifier: 'mfReview' }, 'reject')).toMatchObject({
    action: 'reject',
    requestId: 'request',
  });
});

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const f = vi.hoisted(() => ({ messages: [] as object[], jump: vi.fn(), info: vi.fn(), error: vi.fn() }));
vi.mock('../runtime/chat-controller-registry', () => ({
  chatControllerRegistry: { get: () => ({ shownMessages: f.messages }) },
}));
vi.mock('@/features/session-panel/activity-source', () => ({ jumpToActivitySource: f.jump }));
vi.mock('@/lib/toast', () => ({ mfToast: { info: f.info, error: f.error } }));
import { setSessionNavigator } from '@/lib/session-nav';
import { takeTurn } from '../navigation-turn';
import { openSessionPlace } from '../open-session-place';

const place = { chatId: 'c2', messageId: 'a1' };
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  f.messages = [];
  f.jump.mockResolvedValue('shown');
  setSessionNavigator(async () => true);
});
afterEach(() => {
  vi.useRealTimers();
  setSessionNavigator(null);
  document.body.innerHTML = '';
});
const arrive = () => {
  document.body.innerHTML = '<div data-mf-chat-thread data-mf-chat-id="c2"></div>';
  f.messages = [{ id: 'a1' }];
};

it('waits for the messages of the session it opened, and says when that message is gone', async () => {
  f.jump.mockResolvedValue('missing');
  const opening = openSessionPlace({ ...place, words: 'late refunds' });
  await vi.advanceTimersByTimeAsync(500);
  expect(f.jump).not.toHaveBeenCalled();
  arrive();
  await vi.advanceTimersByTimeAsync(100);
  await opening;
  expect(f.jump).toHaveBeenCalledExactlyOnceWith('c2', { messageId: 'a1', words: 'late refunds' });
  expect(f.info).toHaveBeenCalledWith('That message is no longer in this session');
});

it('gives way to another pick on the way', async () => {
  const opening = openSessionPlace(place);
  await vi.advanceTimersByTimeAsync(100);
  takeTurn();
  arrive();
  await vi.advanceTimersByTimeAsync(100);
  await opening;
  expect(f.jump).not.toHaveBeenCalled();
});

it('says so when the session can’t be opened', async () => {
  setSessionNavigator(async () => false);
  await openSessionPlace(place);
  expect(f.error).toHaveBeenCalledExactlyOnceWith('Couldn’t open the session', expect.anything());
});

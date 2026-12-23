import { expect, it, vi } from 'vitest';

vi.mock('expo-router', () => ({ router: { push: vi.fn() } }));

import { router } from 'expo-router';
import { openScreen } from '../open-screen';

it('opens one screen for a double tap, and opens it again later', () => {
  vi.useFakeTimers();
  openScreen('/chat/a');
  openScreen('/chat/a');
  expect(router.push).toHaveBeenCalledTimes(1);
  openScreen('/chat/b');
  expect(router.push).toHaveBeenLastCalledWith('/chat/b');
  vi.advanceTimersByTime(1000);
  openScreen('/chat/b');
  expect(router.push).toHaveBeenCalledTimes(3);
  vi.useRealTimers();
});

import { afterEach, expect, it, vi } from 'vitest';
import { openSessionById, setSessionNavigator } from '../session-nav';

afterEach(() => {
  setSessionNavigator(null);
  vi.restoreAllMocks();
});

it('opens a session through the registered navigator, and only warns while there is none', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const nav = vi.fn();
  expect(openSessionById('too-early')).toBe(false);
  expect(warn).toHaveBeenCalledTimes(1);

  setSessionNavigator(nav);
  expect(openSessionById('chat-123')).toBe(true);
  expect(warn).toHaveBeenCalledTimes(1);

  setSessionNavigator(null);
  expect(openSessionById('too-late')).toBe(false);
  expect(nav).toHaveBeenCalledExactlyOnceWith('chat-123');
});

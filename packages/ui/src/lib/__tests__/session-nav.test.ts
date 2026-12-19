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

it('opens a conversation on another worker only through that worker’s navigator', async () => {
  const { setActiveDaemon } = await import('../daemon/active-daemon');
  const { openSessionOn } = await import('../session-nav');
  const local = { id: 'local', kind: 'local' as const, label: 'This Mac', baseUrl: 'http://127.0.0.1:1', token: null };
  const studio = { id: 'studio', kind: 'remote' as const, label: 'Studio', baseUrl: 'https://studio', token: 't' };
  setActiveDaemon(local);
  const onMac = vi.fn();
  setSessionNavigator(onMac);
  setActiveDaemon(studio);
  openSessionOn('studio', 'chat-on-studio');
  expect(onMac).not.toHaveBeenCalled();

  const onStudio = vi.fn();
  setSessionNavigator(onStudio);
  expect(onStudio).toHaveBeenCalledExactlyOnceWith('chat-on-studio');
  setSessionNavigator(onStudio);
  expect(onStudio).toHaveBeenCalledTimes(1);
  setActiveDaemon(local);
});

import { afterEach, expect, it, vi } from 'vitest';
import { openSessionById, setSessionNavigator } from '../session-nav';

afterEach(() => {
  setSessionNavigator(null);
  vi.restoreAllMocks();
});

it('opens a session through the registered navigator, and only warns while there is none', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const nav = vi.fn(async () => true);
  expect(openSessionById('too-early')).toBe(false);
  expect(warn).toHaveBeenCalledTimes(1);

  setSessionNavigator(nav);
  const isCurrent = () => true;
  expect(await openSessionById('chat-123', isCurrent)).toBe(true);
  expect(warn).toHaveBeenCalledTimes(1);

  setSessionNavigator(null);
  expect(openSessionById('too-late')).toBe(false);
  expect(nav).toHaveBeenCalledExactlyOnceWith('chat-123', isCurrent);
});

it('opens a conversation on another worker only through that worker’s navigator', async () => {
  const { setActiveDaemon } = await import('../daemon/active-daemon');
  const { openSessionOn } = await import('../session-nav');
  const local = { id: 'local', kind: 'local' as const, label: 'This Mac', baseUrl: 'http://127.0.0.1:1', token: null };
  const studio = { id: 'studio', kind: 'remote' as const, label: 'Studio', baseUrl: 'https://studio', token: 't' };
  setActiveDaemon(local);
  const onMac = vi.fn(async () => true);
  setSessionNavigator(onMac);
  setActiveDaemon(studio);
  const isCurrent = () => true;
  const replaced = openSessionOn('studio', 'asked-first');
  const opened = openSessionOn('studio', 'chat-on-studio', isCurrent);
  expect(await replaced).toBe(false);
  expect(onMac).not.toHaveBeenCalled();

  const onStudio = vi.fn(async () => true);
  setSessionNavigator(onStudio);
  expect(await opened).toBe(true);
  expect(onStudio).toHaveBeenCalledExactlyOnceWith('chat-on-studio', isCurrent);
  setSessionNavigator(onStudio);
  expect(onStudio).toHaveBeenCalledTimes(1);
  setActiveDaemon(local);
});

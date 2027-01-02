// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import type { ElectronShell } from '@qlan-ro/mainframe-types';
import { getHost, resetHostForTesting } from '../../index';
import { ElectronAdapter } from '../adapter';

const shell = {
  log: vi.fn<ElectronShell['log']>(async () => {}),
  setSidebarMaterial: vi.fn<ElectronShell['setSidebarMaterial']>(async () => {}),
  on: vi.fn<ElectronShell['on']>(() => () => {}),
};
const adapter = () => new ElectronAdapter(shell as unknown as ElectronShell, 31500);

afterEach(() => {
  resetHostForTesting();
  delete window.mainframeShell;
  delete window.__MAINFRAME_BOOT_PORT__;
});

it('is the host of a window with the Electron preload, on the port the shell leaves there', async () => {
  window.mainframeShell = shell as unknown as ElectronShell;
  window.__MAINFRAME_BOOT_PORT__ = 31500;
  expect(getHost()).toBeInstanceOf(ElectronAdapter);
  await expect(getHost().daemon.port()).resolves.toBe(31500);
});

it('refuses what a later step brings, in words for a person', async () => {
  const host = adapter();
  const calls = [
    host.terminal.create({ id: 'a', cwd: '/', cols: 80, rows: 24 }, { onData: () => {}, onExit: () => {} }),
    host.fs.openPath('/tmp/a.txt'),
    host.fs.saveDownload('a.md', ''),
    host.cloudSession.get('https://cloud.test'),
    host.daemons.setToken('a', 'b'),
    host.updates.check(),
    host.computerHelper.tryAgain(),
    host.presence.follow({ baseUrl: 'https://worker.test', token: null }),
  ];
  for (const call of calls) await expect(call).rejects.toThrow('is not part of the Electron app yet');
  expect(() => host.preview.mount(document.body, 'https://example.test')).toThrow('not part of the Electron app yet');
});

it('offers no approval window and no SSH workers, so the interface hides them', () => {
  expect(adapter()).not.toHaveProperty('credentialApproval');
  expect(adapter()).not.toHaveProperty('personalWorkers');
});

it('has no errors for what the interface asks at every start', async () => {
  const host = adapter();
  await expect(host.daemons.list()).resolves.toEqual([]);
  await expect(host.presence.follow(null)).resolves.toBeUndefined();
  await expect(host.computerHelper.status()).resolves.toBe('unsupported');
  await expect(host.updates.onStatus(() => {})).resolves.toBeTypeOf('function');
  await expect(host.notify()).resolves.toBe(false);
});

it('shows the sidebar material behind any width, and removes it at none', async () => {
  await adapter().setSidebarMaterial(316, false);
  await adapter().setSidebarMaterial(0, true);
  expect(shell.setSidebarMaterial.mock.calls).toEqual([
    [true, false],
    [false, true],
  ]);
});

it('logs data that could not cross to the shell as it is', () => {
  const loop: Record<string, unknown> = {};
  loop['self'] = loop;
  adapter().log('warn', 'test', 'a', { act: () => {}, n: 1 });
  adapter().log('warn', 'test', 'b', loop);
  expect(shell.log.mock.calls.map(([record]) => record.data)).toEqual([{ n: 1 }, '[object Object]']);
});

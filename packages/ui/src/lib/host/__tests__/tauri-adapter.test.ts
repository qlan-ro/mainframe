// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import { TauriAdapter } from '../tauri-adapter';

const shell = vi.hoisted(() => {
  // The bridge reads this once, when it loads.
  Object.assign(window, { __TAURI_INTERNALS__: {} });
  return {
    invoke: vi.fn(),
    sendNotification: vi.fn(),
    isPermissionGranted: vi.fn(),
    requestPermission: vi.fn(),
    startDragging: vi.fn(),
  };
});

vi.mock('@tauri-apps/api/core', () => ({
  invoke: shell.invoke,
  Channel: class {
    onmessage: ((message: unknown) => void) | null = null;
  },
}));
vi.mock('@tauri-apps/api/webviewWindow', () => ({
  getCurrentWebviewWindow: () => ({ startDragging: shell.startDragging }),
}));
vi.mock('@tauri-apps/plugin-opener', () => ({
  openUrl: (url: string) => shell.invoke('plugin:opener|open_url', { url }),
}));
vi.mock('@tauri-apps/plugin-notification', () => ({
  sendNotification: shell.sendNotification,
  isPermissionGranted: shell.isPermissionGranted,
  requestPermission: shell.requestPermission,
}));

const host = new TauriAdapter();

beforeEach(() => {
  for (const command of Object.values(shell)) command.mockReset().mockResolvedValue(undefined);
});

it.each<[string, () => unknown, unknown, unknown[]]>([
  ['app.getInfo', () => host.app.getInfo(), { version: '1.0', author: 'q', homedir: '/h' }, ['get_app_info']],
  [
    'shell.openExternal',
    () => host.shell.openExternal('https://x.test'),
    undefined,
    ['plugin:opener|open_url', { url: 'https://x.test' }],
  ],
  [
    'fs.saveDownload',
    () => host.fs.saveDownload('chat-1.md', '# Plan'),
    undefined,
    ['save_download', { name: 'chat-1.md', content: '# Plan' }],
  ],
  [
    'fs.copyFile',
    () => host.fs.copyFile('Plan.html', '<h1>Plan</h1>'),
    undefined,
    ['copy_file', { name: 'Plan.html', content: '<h1>Plan</h1>' }],
  ],
  ['daemon.port', () => host.daemon.port(), 31500, ['get_daemon_port']],
  ['daemon.failure', () => host.daemon.failure(), 'Port taken', ['get_daemon_failure']],
  ['daemon.owns', () => host.daemon.owns(4242), false, ['owns_daemon', { pid: 4242 }]],
  ['updates.check', () => host.updates.check(), { state: 'available', version: '2.0.0' }, ['updater_check']],
  [
    'presence.reportActivity',
    () => host.presence.reportActivity('idle'),
    undefined,
    ['report_activity', { state: 'idle' }],
  ],
  [
    'presence.follow',
    () => host.presence.follow({ baseUrl: 'https://studio.example', token: 't' }),
    undefined,
    ['presence_follow', { daemon: { baseUrl: 'https://studio.example', token: 't' } }],
  ],
  [
    'log',
    () => host.log('info', 'test-module', 'hello'),
    undefined,
    ['host_log', { level: 'info', module: 'test-module', message: 'hello', data: null }],
  ],
  [
    'log with data',
    () => host.log('warn', 'auth', 'token expired', { code: 401 }),
    undefined,
    ['host_log', { level: 'warn', module: 'auth', message: 'token expired', data: { code: 401 } }],
  ],
  ['computerHelper.status', () => host.computerHelper.status(), 'running', ['computer_helper_status']],
  ['computerHelper.tryAgain', () => host.computerHelper.tryAgain(), undefined, ['computer_helper_try_again']],
  ['computerHelper.openSetup', () => host.computerHelper.openSetup(), undefined, ['computer_helper_open_setup']],
  [
    'computerHelper.openPermission',
    () => host.computerHelper.openPermission('accessibility'),
    undefined,
    ['computer_helper_open_permission', { permission: 'accessibility' }],
  ],
])('%s runs its shell command and returns the answer', async (_name, call, answer, command) => {
  shell.invoke.mockResolvedValue(answer);
  expect(await call()).toEqual(answer);
  expect(shell.invoke).toHaveBeenCalledExactlyOnceWith(...command);
});

it.each([
  ['not_started', 'initializing'],
  ['starting', 'starting'],
  ['started:pid=4242', 'starting'],
  ['ready', 'ready'],
  ['running:4242', 'ready'],
  ['exited', 'stopped'],
  ['error:boom', 'unavailable'],
])('reads the shell’s daemon status %s as %s', async (raw, status) => {
  shell.invoke.mockResolvedValue(raw);
  expect(await host.daemon.status()).toBe(status);
});

it.each([
  ['sends at once when permission is granted', true, undefined, 0, 1],
  ['asks for permission first, then sends', false, 'granted', 1, 1],
  ['warns and sends nothing when permission is denied', false, 'denied', 1, 0],
])('notify %s', async (_name, granted, answer, asked, sent) => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  shell.isPermissionGranted.mockResolvedValue(granted);
  shell.requestPermission.mockResolvedValue(answer);

  await host.notify('Claude needs your attention', 'Which database?');
  expect(shell.requestPermission).toHaveBeenCalledTimes(asked);
  const notification = { title: 'Claude needs your attention', body: 'Which database?' };
  expect(shell.sendNotification.mock.calls).toEqual(Array(sent).fill([notification]));
  expect(warn).toHaveBeenCalledTimes(1 - sent);
  warn.mockRestore();
});

it('drags the window from a drag region, but not from an island that opts out', () => {
  host.init();
  // A workspace tab is a `div role="tab"`, which only the explicit opt-out keeps from dragging.
  document.body.innerHTML = '<div data-drag-region><div data-no-drag><div role="tab"></div></div></div>';
  const press = (selector: string) =>
    document
      .querySelector(selector)!
      .dispatchEvent(new MouseEvent('mousedown', { button: 0, detail: 1, bubbles: true }));

  press('[role="tab"]');
  expect(shell.startDragging).not.toHaveBeenCalled();
  press('[data-drag-region]');
  expect(shell.startDragging).toHaveBeenCalledTimes(1);
});

it('delivers terminal output as bytes', async () => {
  const onData = vi.fn();
  await host.terminal.create({ id: 'term-1', cwd: '/tmp', cols: 80, rows: 24 }, { onData, onExit: vi.fn() });
  const [command, { onData: channel }] = shell.invoke.mock.calls[0]!;
  expect(command).toBe('terminal_create');

  channel.onmessage(new Uint8Array([104, 105]).buffer);
  expect(onData).toHaveBeenCalledExactlyOnceWith(new Uint8Array([104, 105]));
});

// @vitest-environment jsdom
/** The launch hooks over the real sandbox and layout stores; only the launch API is faked. */
import { beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { LaunchConfiguration } from '@qlan-ro/mainframe-types';
import { fetchLaunchConfigs, fetchLaunchStatuses, startLaunchConfig, stopLaunchConfig } from '@/lib/api/launch';
import { daemonWs } from '@/lib/daemon/ws-client';
import { mfToast } from '@/lib/toast';
import { activeLaunchScope } from '@/lib/launch-scope';
import { useLayoutStore } from '@/store/layout';
import type { RunTab } from '@/store/run-pane';
import { filterRunByScope } from '@/store/run-scope-filter';
import { useSandboxStore } from '@/store/sandbox';
import { useLaunchActions } from '../use-launch-actions';

vi.mock('@/lib/api/launch');
vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn(), dismissIfActive: vi.fn() } }));
vi.mock('@/store/terminal-cleanup', () => ({ killAndDisposeCachedTerminals: vi.fn() }));

const SCOPE = 'proj-B:/ws/b';
const config = (name: string, over: Partial<LaunchConfiguration> = {}): LaunchConfiguration => ({
  name,
  runtimeExecutable: 'npm',
  runtimeArgs: [],
  port: null,
  url: null,
  ...over,
});
const dev = config('dev', { preview: true, port: 5357 });
const api = config('API server');
const web = config('web', { preview: true });

const status = (over: object = {}) => ({ statuses: {}, tunnelUrls: {}, effectivePath: '/ws/b', ...over });
const tabs = () => (useLayoutStore.getState().run?.panes ?? []).flatMap((pane) => pane.tabs);

async function launch() {
  const hook = renderHook(() => useLaunchActions(31415, 'proj-B', 'chat-1', undefined));
  await act(async () => {});
  return hook.result;
}

beforeEach(() => {
  vi.clearAllMocks();
  useSandboxStore.setState(useSandboxStore.getInitialState(), true);
  useLayoutStore.setState({ layout: { top: ['chat'], topFlex: {} }, run: null });
  vi.mocked(fetchLaunchConfigs).mockResolvedValue([dev, api, web]);
  vi.mocked(fetchLaunchStatuses).mockReset().mockResolvedValue(status());
  vi.mocked(startLaunchConfig).mockResolvedValue(undefined);
  vi.mocked(stopLaunchConfig).mockResolvedValue(undefined);
});

it('opens a tab for each live config that has none in this project and worktree', async () => {
  const tab = (id: string, name: string, scopeKey: string): RunTab => ({
    id,
    kind: 'preview',
    title: name,
    config: name,
    scopeKey,
  });
  const open = [tab('dev-A', 'dev', 'proj-A:/ws/a'), tab('web-B', 'web', SCOPE)];
  useLayoutStore.setState({
    layout: { top: ['chat', 'workspace'], topFlex: {} },
    run: { dir: 'v', flex: [1, 1], panes: [{ id: 'pane', tabs: open, active: 'dev-A' }] },
  });
  const statuses = { dev: 'running', 'API server': 'starting', web: 'running' };
  vi.mocked(fetchLaunchStatuses).mockResolvedValue(status({ statuses }));
  await launch();
  expect(tabs()).toEqual([
    ...open,
    // The id is the Tauri webview's label, which allows no space.
    {
      ...tab('', 'dev', SCOPE),
      id: expect.stringMatching(/^preview-dev-\w{8}$/),
      port: 5357,
      command: expect.any(String),
    },
    {
      ...tab('', 'API server', SCOPE),
      id: expect.stringMatching(/^console-API_server-\w{8}$/),
      kind: 'console',
      command: expect.any(String),
    },
  ]);
});

it('keeps a status the socket changed while an older one was being fetched, and opens no tab for it', async () => {
  let resolve!: (value: ReturnType<typeof status>) => void;
  vi.mocked(fetchLaunchStatuses).mockReturnValue(new Promise((done) => (resolve = done)));
  await launch();
  act(() => useSandboxStore.getState().setProcessStatus(SCOPE, 'dev', 'stopped'));
  await act(async () => resolve(status({ statuses: { dev: 'running', web: 'failed' } })));
  expect(useSandboxStore.getState().processStatuses[SCOPE]).toEqual({ dev: 'stopped', web: 'failed' });
  expect(tabs()).toEqual([]);
});

it('seeds the tunnel URLs, and the buffered output of a process that has shown none', async () => {
  useSandboxStore.getState().appendLog(SCOPE, 'web', 'already here', 'stdout');
  const line = (data: string) => [{ stream: 'stdout', data }];
  vi.mocked(fetchLaunchStatuses).mockResolvedValue(
    status({
      statuses: { dev: 'stopped', web: 'stopped' },
      tunnelUrls: { dev: 'https://dev.trycloudflare.com' },
      outputBuffer: { dev: line('hello-from-launch\n'), web: line('already here') },
    }),
  );
  await launch();
  expect(useSandboxStore.getState().tunnelUrls[SCOPE]).toEqual({ dev: 'https://dev.trycloudflare.com' });
  expect(useSandboxStore.getState().logsOutput).toMatchObject([
    { scopeKey: SCOPE, name: 'web', data: 'already here', stream: 'stdout' },
    { scopeKey: SCOPE, name: 'dev', data: 'hello-from-launch\n', stream: 'stdout' },
  ]);
});

it('says why the daemon refused a start, until a start works', async () => {
  vi.mocked(startLaunchConfig).mockRejectedValueOnce(new Error('Port 5357 is already in use.'));
  const result = await launch();
  await act(async () => result.current.handleLaunch(dev));
  expect(mfToast.error).toHaveBeenCalledExactlyOnceWith('Failed to start "dev": Port 5357 is already in use.', {
    id: expect.any(String),
  });
  expect(mfToast.dismissIfActive).not.toHaveBeenCalled();
  await act(async () => result.current.handleLaunch(dev));
  const { id } = vi.mocked(mfToast.error).mock.lastCall![1]!;
  expect(mfToast.dismissIfActive).toHaveBeenCalledExactlyOnceWith(id);
});

it('selects the config last started in this scope, and reads the daemon again after a start and a stop', async () => {
  useSandboxStore.getState().setSelectedConfig('other:/x', 'web');
  const result = await launch();
  expect(result.current.selectedConfigName).toBe('dev');
  await act(async () => result.current.handleLaunch(api));
  expect(result.current.selectedConfigName).toBe('API server');
  expect(fetchLaunchStatuses).toHaveBeenCalledTimes(2);
  await act(async () => result.current.handleStop(api));
  expect(fetchLaunchStatuses).toHaveBeenCalledTimes(3);
});

it('runs, shows and stops a config in the folder picked before the first message', async () => {
  const folder = '/ws/b';
  const { result } = renderHook(() => useLaunchActions(31415, 'proj-B', undefined, folder));
  await act(async () => {});
  expect(fetchLaunchConfigs).toHaveBeenCalledExactlyOnceWith(31415, 'proj-B', { folder });
  expect(fetchLaunchStatuses).toHaveBeenCalledExactlyOnceWith(31415, 'proj-B', { folder });

  await act(async () => result.current.handleLaunch(dev));
  expect(startLaunchConfig).toHaveBeenCalledExactlyOnceWith(31415, 'proj-B', 'dev', { folder });
  const shown = filterRunByScope(useLayoutStore.getState().run, activeLaunchScope('proj-B', folder, '/ws/first'));
  expect(shown?.panes.flatMap((pane) => pane.tabs)).toMatchObject([{ kind: 'preview', config: 'dev' }]);

  await act(async () => result.current.handleStop(dev));
  expect(stopLaunchConfig).toHaveBeenCalledExactlyOnceWith(31415, 'proj-B', 'dev', { folder });
});

it('ignores a late answer for the folder picked before', async () => {
  let answerOld!: (configs: LaunchConfiguration[]) => void;
  vi.mocked(fetchLaunchConfigs)
    .mockReturnValueOnce(new Promise((resolve) => (answerOld = resolve)))
    .mockResolvedValueOnce([web]);
  const { result, rerender } = renderHook(({ folder }) => useLaunchActions(31415, 'proj-B', undefined, folder), {
    initialProps: { folder: '/ws/a' },
  });
  rerender({ folder: '/ws/b' });
  await act(async () => {});
  await act(async () => answerOld([dev]));
  expect(result.current.configs).toEqual([web]);
});

/** Makes the chat work, and waits for the reread that follows. */
function chatWork() {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const onEvent = vi.spyOn(daemonWs, 'onEvent');
  onTestFinished(() => {
    vi.useRealTimers();
    onEvent.mockRestore();
  });
  return async () => {
    act(() => onEvent.mock.calls.forEach(([handler]) => handler({ type: 'context.updated', chatId: 'chat-1' })));
    await act(async () => vi.advanceTimersByTime(1000));
    await act(async () => {});
  };
}

it('reads the configs again after the chat worked, and leaves a closed tab and a cleared console alone', async () => {
  const work = chatWork();
  const outputBuffer = { dev: [{ stream: 'stdout', data: 'ready\n' }] };
  vi.mocked(fetchLaunchConfigs).mockResolvedValue([dev]);
  vi.mocked(fetchLaunchStatuses).mockResolvedValue(status({ statuses: { dev: 'running' }, outputBuffer }));
  const result = await launch();
  expect(tabs()).toHaveLength(1);
  act(() => {
    useLayoutStore.setState({ run: null });
    useSandboxStore.getState().clearLogsForProcess(SCOPE, 'dev');
  });

  vi.mocked(fetchLaunchConfigs).mockResolvedValue([dev, api]);
  await work();
  expect(result.current.configs).toEqual([dev, api]);
  expect(tabs()).toEqual([]);
  expect(useSandboxStore.getState().logsOutput).toEqual([]);
});

it('leaves the closed tab of a running server closed for every later reader, until the server has stopped', async () => {
  useLayoutStore.getState().setActiveSession('chat-1');
  vi.mocked(fetchLaunchStatuses).mockResolvedValue(status({ statuses: { dev: 'running' } }));
  await launch();
  const { panes } = useLayoutStore.getState().run!;
  act(() => useLayoutStore.getState().closeRunTab(panes[0]!.id, tabs()[0]!.id));

  await launch();
  expect(tabs()).toEqual([]);

  act(() => useSandboxStore.getState().setProcessStatus(SCOPE, 'dev', 'stopped'));
  await launch();
  expect(tabs()).toMatchObject([{ config: 'dev' }]);
});

it('opens the tab of a running server once its configs can be read, and leaves a cleared console alone', async () => {
  const work = chatWork();
  const outputBuffer = { dev: [{ stream: 'stdout', data: 'ready\n' }] };
  vi.mocked(fetchLaunchConfigs).mockRejectedValueOnce(new Error('unreadable')).mockResolvedValue([dev]);
  vi.mocked(fetchLaunchStatuses).mockResolvedValue(status({ statuses: { dev: 'running' }, outputBuffer }));
  await launch();
  expect(tabs()).toEqual([]);
  expect(useSandboxStore.getState().logsOutput).toHaveLength(1);
  act(() => useSandboxStore.getState().clearLogsForProcess(SCOPE, 'dev'));

  await work();
  expect(tabs()).toMatchObject([{ config: 'dev' }]);
  expect(useSandboxStore.getState().logsOutput).toEqual([]);
});

it('marks a server stopped that a restarted daemon no longer lists, and forgets its tunnel', async () => {
  const connection = vi.spyOn(daemonWs, 'subscribeConnection');
  const online = vi.spyOn(daemonWs, 'connected', 'get').mockReturnValue(true);
  onTestFinished(() => [connection, online].forEach((spy) => spy.mockRestore()));
  const tunnelUrls = { dev: 'https://dev.trycloudflare.com' };
  vi.mocked(fetchLaunchStatuses).mockResolvedValue(status({ statuses: { dev: 'running' }, tunnelUrls }));
  const result = await launch();
  expect(result.current.scopeStatuses).toEqual({ dev: 'running' });

  vi.mocked(fetchLaunchStatuses).mockResolvedValue(status());
  for (const connected of [false, true]) {
    online.mockReturnValue(connected);
    await act(async () => connection.mock.calls.forEach(([listener]) => listener()));
  }
  await act(async () => {});
  expect(result.current.scopeStatuses).toEqual({ dev: 'stopped' });
  expect(useSandboxStore.getState().tunnelUrls[SCOPE]).toEqual({});
});

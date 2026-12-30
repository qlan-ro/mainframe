import { act, render, renderHook, screen, waitFor, fireEvent } from '@testing-library/react';
import { Alert } from 'react-native';
import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
type Status = { statuses: Record<string, string>; tunnelUrls: Record<string, string>; effectivePath: string };
const api = vi.hoisted(() => ({
  getLaunchConfigs: vi.fn(),
  getLaunchStatus: vi.fn(async (): Promise<Status> => ({
    statuses: {},
    tunnelUrls: {},
    effectivePath: '/p1',
  })),
  startLaunch: vi.fn(async () => undefined),
  stopLaunch: vi.fn(async () => undefined),
}));
vi.mock('../../../lib/api', () => api);
const socket = vi.hoisted(() => ({ changed: (_connected: boolean): void => {} }));
vi.mock('../../../lib/daemon-client', () => ({
  daemonClient: {
    onConnectionChange: (handler: (connected: boolean) => void) => {
      socket.changed = handler;
      return () => {};
    },
  },
}));

import { routeEvent } from '../../../lib/event-router';
import { useSandboxStore } from '../../../store/sandbox';
import { LaunchListNotice } from '../LaunchListNotice';
import { useConfigStatuses } from '../useConfigStatuses';
import { useLaunchActions, useLaunchConfigs } from '../useLaunch';

const web = { name: 'web', command: 'pnpm dev', preview: true };

function Screen() {
  const { configs, state, reload } = useLaunchConfigs('p1', 'chat');
  return configs.length ? <p>{configs[0]!.name}</p> : <LaunchListNotice state={state} onRetry={reload} />;
}

beforeEach(() => vi.clearAllMocks());

it('says a failed load failed, and loads the configs again on request', async () => {
  api.getLaunchConfigs.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([web]);
  render(<Screen />);
  expect(screen.getByTestId('sandbox-loading')).toBeTruthy();
  fireEvent.click(await screen.findByTestId('sandbox-retry'));
  expect(await screen.findByText('web')).toBeTruthy();
});

it('says when a project has no launch configs, instead of loading for good', async () => {
  api.getLaunchConfigs.mockResolvedValueOnce([]);
  render(<Screen />);
  expect((await screen.findByTestId('sandbox-ready')).textContent).toContain('Nothing to launch');
});

it('still lists and stops a server whose worktree, and its configs with it, was deleted', async () => {
  api.getLaunchConfigs.mockRejectedValueOnce(new Error('no such folder'));
  const statuses = { web: 'running', api: 'stopped' };
  api.getLaunchStatus.mockResolvedValueOnce({ statuses, tunnelUrls: {}, effectivePath: '/p1/.worktrees/gone' });
  const { result } = renderHook(() => ({
    ...useLaunchConfigs('p1', 'chat'),
    ...useLaunchActions('p1', 'chat'),
  }));
  await waitFor(() => expect(result.current.state).toBe('failed'));
  expect(result.current.configs).toEqual([{ name: 'web', command: '', preview: false, unlisted: true }]);
  act(() => result.current.stop('web'));
  expect(api.stopLaunch).toHaveBeenCalledWith('p1', 'web', 'chat');

  const stopped = { type: 'launch.status', projectId: 'p1', name: 'web', status: 'stopped' } as const;
  act(() => routeEvent({ ...stopped, effectivePath: '/p1/.worktrees/gone' }));
  expect(result.current.configs).toEqual([]);
});

it('starts a config once for two taps, and shows why it could not start', async () => {
  const alert = vi.spyOn(Alert, 'alert');
  api.startLaunch.mockRejectedValueOnce(new Error('Port 3000 is in use'));
  const { result } = renderHook(() => useLaunchActions('p1', 'chat'));
  act(() => {
    result.current.start('web');
    result.current.start('web');
  });
  await waitFor(() => expect(alert).toHaveBeenCalledWith('Could not start web', 'Port 3000 is in use'));
  expect(api.startLaunch).toHaveBeenCalledTimes(1);
  act(() => result.current.start('web'));
  expect(api.startLaunch).toHaveBeenCalledTimes(2);
});

it('drops a server and its preview address when the daemon no longer lists it after a reconnect', async () => {
  api.getLaunchConfigs.mockResolvedValueOnce([web]).mockResolvedValueOnce([web]);
  const tunnelUrls = { web: 'https://old.trycloudflare.com' };
  api.getLaunchStatus
    .mockResolvedValueOnce({ statuses: { web: 'running' }, tunnelUrls, effectivePath: '/p1' })
    .mockResolvedValueOnce({ statuses: {}, tunnelUrls: {}, effectivePath: '/p1' });
  render(<Screen />);
  const { getState } = useSandboxStore;
  await waitFor(() => expect(getState().tunnelUrls.get('p1:/p1:web')).toBe(tunnelUrls.web));
  act(() => socket.changed(false));
  act(() => socket.changed(true));
  await waitFor(() => expect(getState().processStatuses.get('p1:/p1:web')).toBe('stopped'));
  expect(getState().tunnelUrls.has('p1:/p1:web')).toBe(false);
});

it('shows and stops the server of the worktree its chat works in, not the project folder’s', async () => {
  const names = ['web'];
  api.getLaunchConfigs.mockResolvedValueOnce([web]);
  api.getLaunchStatus.mockResolvedValueOnce({ statuses: {}, tunnelUrls: {}, effectivePath: '/p1/.worktrees/a' });
  const { result } = renderHook(() => {
    const { state, scope } = useLaunchConfigs('p1', 'chat-a');
    const statuses = useConfigStatuses(scope, names);
    return { state, statuses, ...useLaunchActions('p1', 'chat-a') };
  });
  await waitFor(() => expect(result.current.state).toBe('ready'));
  expect(api.getLaunchConfigs).toHaveBeenCalledWith('p1', 'chat-a');
  expect(api.getLaunchStatus).toHaveBeenCalledWith('p1', 'chat-a');

  const running = { type: 'launch.status', projectId: 'p1', name: 'web', status: 'running' } as const;
  act(() => routeEvent({ ...running, effectivePath: '/p1' }));
  expect(result.current.statuses).toEqual([{ name: 'web', status: 'stopped' }]);
  act(() => routeEvent({ ...running, effectivePath: '/p1/.worktrees/a' }));
  expect(result.current.statuses).toEqual([{ name: 'web', status: 'running' }]);

  act(() => result.current.stop('web'));
  expect(api.stopLaunch).toHaveBeenCalledWith('p1', 'web', 'chat-a');
});

it('lists six start scripts, the services and what has run, and every script on request', async () => {
  const script = (name: string, start: boolean) => ({
    ...web,
    name,
    source: { file: 'package.json', title: name, start },
  });
  const starts = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((name) => `dev ${name}`);
  const postgres = { ...web, name: 'postgres', source: { file: 'compose.yaml', title: 'postgres', start: true } };
  const others = [script('build', false), script('test', false)];
  api.getLaunchConfigs.mockResolvedValueOnce([...starts.map((name) => script(name, true)), ...others, postgres]);
  const statuses = { test: 'failed' };
  api.getLaunchStatus.mockResolvedValueOnce({ statuses, tunnelUrls: {}, effectivePath: '/p2' });
  const { result } = renderHook(() => useLaunchConfigs('p2', 'chat'));
  await waitFor(() => expect(result.current.state).toBe('ready'));
  const names = () => result.current.configs.map(({ name }) => name);
  const short = [...starts.slice(0, 6), 'test', 'postgres'];
  expect(names()).toEqual(short);
  expect(result.current.more).toBe('All 9 scripts…');
  act(() => result.current.toggle());
  expect(names()).toEqual([...starts, 'build', 'test', 'postgres']);
  expect(result.current.more).toBe('Show fewer');
  act(() => result.current.toggle());
  expect(names()).toEqual(short);
});

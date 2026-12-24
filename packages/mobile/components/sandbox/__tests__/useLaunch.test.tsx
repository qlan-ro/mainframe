import { act, render, renderHook, screen, waitFor, fireEvent } from '@testing-library/react';
import { Alert } from 'react-native';
import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
type Status = { statuses: Record<string, string>; tunnelUrls: Record<string, string>; effectivePath: string };
const api = vi.hoisted(() => ({
  getLaunchConfigs: vi.fn(),
  getLaunchStatus: vi.fn(async (): Promise<Status> => ({
    statuses: { web: 'running' },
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

import { useSandboxStore } from '../../../store/sandbox';
import { LaunchListNotice } from '../LaunchListNotice';
import { useLaunchActions, useLaunchConfigs } from '../useLaunch';

const web = { name: 'web', command: 'pnpm dev', preview: true };

function Screen() {
  const { configs, state, reload } = useLaunchConfigs('p1');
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
  expect((await screen.findByTestId('sandbox-ready')).textContent).toContain('No launch configs found');
});

it('starts a config once for two taps, and shows why it could not start', async () => {
  const alert = vi.spyOn(Alert, 'alert');
  api.startLaunch.mockRejectedValueOnce(new Error('Port 3000 is in use'));
  const { result } = renderHook(() => useLaunchActions('p1'));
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
  await waitFor(() => expect(getState().tunnelUrls.get('p1:web')).toBe(tunnelUrls.web));
  act(() => socket.changed(false));
  act(() => socket.changed(true));
  await waitFor(() => expect(getState().processStatuses.get('p1:web')).toBe('stopped'));
  expect(getState().tunnelUrls.has('p1:web')).toBe(false);
});

it('keeps the preview of a server in a worktree, which the project folder’s list leaves out', async () => {
  const url = 'https://worktree.trycloudflare.com';
  const { getState } = useSandboxStore;
  getState().setProcessStatus('p1', 'web', 'running', '/p1/.worktrees/a');
  getState().setTunnelUrl('p1', 'web', url);
  api.getLaunchConfigs.mockResolvedValueOnce([web]);
  api.getLaunchStatus.mockResolvedValueOnce({ statuses: { api: 'running' }, tunnelUrls: {}, effectivePath: '/p1' });
  render(<Screen />);
  await waitFor(() => expect(getState().processStatuses.get('p1:api')).toBe('running'));
  expect(getState().processStatuses.get('p1:web')).toBe('running');
  expect(getState().tunnelUrls.get('p1:web')).toBe(url);
});

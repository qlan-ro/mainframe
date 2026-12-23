import { act, render, renderHook, screen, waitFor, fireEvent } from '@testing-library/react';
import { Alert } from 'react-native';
import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
const api = vi.hoisted(() => ({
  getLaunchConfigs: vi.fn(),
  getLaunchStatus: vi.fn(async () => ({ statuses: { web: 'running' }, tunnelUrls: {} })),
  startLaunch: vi.fn(async () => undefined),
  stopLaunch: vi.fn(async () => undefined),
}));
vi.mock('../../../lib/api', () => api);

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

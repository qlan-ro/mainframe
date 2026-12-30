import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { AppState } from 'react-native';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('../ui/spin', () => ({ Spin: () => null }));

vi.mock('../../lib/daemon-client', () => ({
  daemonClient: {
    connected: false,
    connect: async () => {},
    disconnect() {},
    onEvent: () => () => {},
    onConnectionChange: () => () => {},
    pause() {},
    wake: () => useServersStore.getState().setStatus('s1', 'connecting'),
  },
}));
vi.mock('../../lib/switch-server', () => ({ loadInitialData() {}, refreshSettings() {} }));
vi.mock('../../lib/push-registration', () => ({ keepPushRegistered: () => () => {} }));

import { useAppInit } from '../../hooks/useAppInit';
import { useWorkerPage } from '../../hooks/useLostWorker';
import { useServersStore } from '../../store/servers';
import { ConnectionLine } from './ConnectionLine';

beforeEach(() => {
  vi.useFakeTimers();
  useWorkerPage.setState({ open: false });
  useServersStore.setState({
    servers: [{ id: 's1', label: 'Studio Mac', host: 'studio.example.dev', pairedAt: 0 }],
    activeId: 's1',
    disconnected: [],
    lostAt: {},
    status: { s1: 'connected' },
  });
});
afterEach(() => vi.useRealTimers());

const status = (next: 'connected' | 'connecting' | 'unreachable') =>
  act(() => void useServersStore.getState().setStatus('s1', next));
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

it('says that it reconnects, then which worker is gone, and goes when the worker answers', () => {
  const { container } = render(<ConnectionLine />);
  status('unreachable');
  wait(900);
  expect(container.textContent).toBe('');
  wait(200);
  expect(container.textContent).toBe('Reconnecting…');
  expect(screen.queryByRole('button')).toBeNull();
  // Every new try reports `connecting` and doesn't start the ten seconds again.
  status('connecting');
  wait(9_000);
  fireEvent.click(screen.getByRole('button', { name: 'Can’t reach Studio Mac' }));
  expect(useWorkerPage.getState().open).toBe(true);
  status('connected');
  expect(container.textContent).toBe('');
});

it.each([
  ['the phone was away', () => (AppState as unknown as { emit: (state: string) => void }).emit('active')],
  [
    'the person had disconnected it',
    () => {
      useServersStore.getState().setDisconnected('s1', true);
      useServersStore.getState().setDisconnected('s1', false);
      useServersStore.getState().setStatus('s1', 'connecting');
    },
  ],
])('waits again before it says anything when %s', (_, comeBack) => {
  renderHook(() => useAppInit());
  const { container } = render(<ConnectionLine />);
  status('unreachable');
  wait(300_000);
  expect(container.textContent).toBe('Can’t reach Studio Mac');
  act(comeBack);
  expect(container.textContent).toBe('');
  wait(1_100);
  expect(container.textContent).toBe('Reconnecting…');
});

import { act, cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { resetHostForTesting } from '@/lib/host';
import { resetWorkerRetries } from '../runtime/worker-feed';
import { useWorkerSessions } from '../runtime/worker-sessions';
import { chat, installWorkers, project, show, shown, useConnection, workers } from './workers-fixture';

const { studio } = workers;
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  resetWorkerRetries();
  useWorkerSessions.setState({ workers: {} });
  await installWorkers();
  studio.projects = [project('p-studio', 'Northwind')];
  studio.chats = [chat('c1', 'Studio landing page', 'p-studio', 10)];
});
afterEach(() => {
  cleanup();
  resetHostForTesting();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('calls the active worker offline only after ten seconds without an answer', async () => {
  show();
  await waitFor(() => expect(useWorkerSessions.getState().workers.studio?.online).toBe(true));
  const target = { id: 'studio', kind: 'remote', label: 'Studio', baseUrl: studio.baseUrl, token: 't' } as const;
  await act(() => shown.switchTo(target));
  await waitFor(() => expect(getActiveDaemon().id).toBe('studio'));
  act(() => useConnection.setState({ state: 'disconnected' }));
  await pass(8000);
  expect(screen.queryByTestId('sidebar-offline')).toBeNull();
  await pass(3000);
  expect(screen.getByTestId('sidebar-offline')).toHaveTextContent('Studio is offline');
});

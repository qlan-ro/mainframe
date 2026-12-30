import { fetchWorker, ok, world } from '../../components/conversations/__tests__/worker-fixture';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as router from 'expo-router';
import { AppState } from '../../vitest.rn-mock';
import { useTokenRevisions } from '../../lib/token-store';
import { useServersStore } from '../../store/servers';
import { useWorkerProjects } from '../useWorkers';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

it.each(['offline', 'missing bots'])(
  'retries only the affected worker (%s) and stops after recovery',
  async (failure) => {
    let failing = false;
    const hosts = new Set<string>();
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const { hostname, pathname } = new URL(url);
      hosts.add(hostname);
      if (failing && hostname === 'south.example' && (failure === 'offline' || pathname.endsWith('/bots'))) {
        throw new Error('Connection dropped');
      }
      return fetchWorker(url, init);
    });
    const { result } = renderHook(useWorkerProjects);
    await advance(0);
    failing = true;
    await act(async () => result.current.refresh());
    expect(result.current.incomplete).toBe(failure === 'missing bots');
    expect(result.current.workers[1]?.state).toBe(failure === 'offline' ? 'offline' : 'connected');
    expect(result.current.workers[1]?.listing?.bots['p-south']).toHaveLength(2);

    hosts.clear();
    world.sameName = true;
    await advance(15_000);
    expect(hosts).toEqual(new Set(['south.example']));
    expect(result.current.workers[0]?.listing?.projects[0]?.name).toBe('Garden north');

    failing = false;
    await advance(15_000);
    expect(result.current.incomplete).toBe(false);
    expect(result.current.workers[1]?.state).toBe('connected');
    expect(result.current.workers[1]?.listing?.projects[0]?.name).toBe('Garden');
    hosts.clear();
    await advance(30_000);
    expect(hosts.size).toBe(0);
  },
);

it.each(['pull', 'foreground', 'focus', 'token', 'pairing', 'reconnect'])(
  'refreshes healthy workers on %s after a retry',
  async (event) => {
    const focus = vi.spyOn(router, 'useIsFocused').mockReturnValue(true);
    world.offline = 'south';
    const { result, rerender } = renderHook(useWorkerProjects);
    await advance(0);
    await advance(15_000);
    if (event === 'foreground') AppState.emit('background');
    if (event === 'focus') {
      focus.mockReturnValue(false);
      rerender();
    }
    if (event === 'reconnect') await act(async () => useServersStore.getState().setDisconnected('south', true));
    world.sameName = true;
    world.offline = null;
    await act(async () => {
      if (event === 'pull') result.current.refresh();
      if (event === 'foreground') AppState.emit('active');
      if (event === 'focus') {
        focus.mockReturnValue(true);
        rerender();
      }
      if (event === 'token') useTokenRevisions.setState({ south: 1 });
      if (event === 'pairing')
        useServersStore.setState(({ servers }) => ({
          servers: servers.map((s) => (s.id === 'south' ? { ...s, pairedAt: s.pairedAt + 1 } : s)),
        }));
      if (event === 'reconnect') useServersStore.getState().setDisconnected('south', false);
    });
    expect(result.current.workers.map((worker) => worker.listing?.projects[0]?.name)).toEqual(['Garden', 'Garden']);
  },
);

it('cancels a slow retry on disconnect and ignores the late response', async () => {
  world.offline = 'south';
  const { result } = renderHook(useWorkerProjects);
  await advance(0);
  const late = Promise.withResolvers<ReturnType<typeof ok>>();
  let signal: AbortSignal | undefined;
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    if (!url.includes('south.example')) return fetchWorker(url, init);
    signal = init.signal!;
    return late.promise;
  });
  await advance(15_000);
  expect(signal?.aborted).toBe(false);
  await act(async () => useServersStore.getState().setDisconnected('south', true));
  expect(signal?.aborted).toBe(true);
  await act(async () => late.resolve(ok([{ id: 'old', name: 'Late' }])));
  await advance(30_000);
  expect(result.current.workers[1]?.state).toBe('disconnected');
  expect(result.current.workers[1]?.listing).toBeUndefined();
  expect(result.current.loading).toBe(false);
});

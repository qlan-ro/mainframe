/** Every mounted consumer reads one shared project list; the store behind it has its own tests. */
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

const { ws, getProjects } = vi.hoisted(() => ({
  getProjects: vi.fn(),
  ws: {
    connected: false,
    listeners: new Set<() => void>(),
    subscribeConnection(listener: () => void) {
      ws.listeners.add(listener);
      return () => ws.listeners.delete(listener);
    },
  },
}));
vi.mock('@/lib/daemon/ws-client', () => ({ daemonWs: ws }));
vi.mock('@/lib/api/projects', () => ({ getProjects }));

import { resetProjectsStore } from '@/store/projects';
import { DaemonPortProvider } from '../runtime/daemon-port-context';
import { useProjects } from '../use-projects';

const wrapper = ({ children }: { children: ReactNode }) => (
  <DaemonPortProvider port={31415}>{children}</DaemonPortProvider>
);
const mount = () => renderHook(() => useProjects(), { wrapper }).result;

beforeEach(() => {
  ws.listeners.clear();
  getProjects.mockReset();
  resetProjectsStore();
});

it('asks once for all its consumers, and shows each of them a removal and a reload', async () => {
  getProjects.mockResolvedValueOnce([{ id: 'p1' }, { id: 'p2' }]).mockResolvedValueOnce([{ id: 'p3' }]);
  const consumers = [mount(), mount()];
  const ids = () => consumers.map(({ current }) => current.projects.map((project) => project.id));
  expect(consumers[0]!.current.loading).toBe(true);

  await waitFor(() =>
    expect(ids()).toEqual([
      ['p1', 'p2'],
      ['p1', 'p2'],
    ]),
  );
  expect(consumers[0]!.current.loading).toBe(false);
  act(() => consumers[0]!.current.removeProjectFromList('p1'));
  expect(ids()).toEqual([['p2'], ['p2']]);
  expect(getProjects).toHaveBeenCalledExactlyOnceWith(31415);

  await act(() => consumers[0]!.current.reloadProjects());
  expect(ids()).toEqual([['p3'], ['p3']]);
});

it('asks again on connect after a failed first request, and no more once answered', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const setConnected = (connected: boolean) =>
    act(() => {
      ws.connected = connected;
      for (const listener of [...ws.listeners]) listener();
    });
  getProjects.mockRejectedValueOnce(new Error('daemon down'));
  const result = mount();
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current).toMatchObject({ projects: [], listed: false });

  getProjects.mockResolvedValue([{ id: 'p1' }]);
  setConnected(false);
  expect(getProjects).toHaveBeenCalledTimes(1);
  setConnected(true);
  await waitFor(() => expect(result.current.projects).toHaveLength(1));

  setConnected(false);
  setConnected(true);
  expect(getProjects).toHaveBeenCalledTimes(2);
});

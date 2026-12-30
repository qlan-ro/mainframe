// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Project } from '@qlan-ro/mainframe-types';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { getProjects } from '@/lib/api/projects';
import { reloadProjects, resetProjectsStore } from '@/store/projects';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { takeProjectChoices, useProjectChoices } from '../project-choices';

type Place = { pinned?: boolean; hidden?: boolean };
const world = vi.hoisted(() => ({
  workers: {} as Record<string, Record<string, { pinnedAt?: string; hidden?: boolean }>>,
  offline: new Set<string>(),
  saves: [] as string[],
}));

vi.mock('@/lib/api/projects', () => ({ getProjects: vi.fn() }));
vi.mock('../placement/worker-client', () => ({
  workerApi: async (worker: string) => ({
    setProjectPlace: async (id: string, { pinned, hidden }: Place) => {
      if (world.offline.has(worker)) throw new Error('offline');
      world.saves.push(id);
      world.workers[worker]![id] = { hidden, pinnedAt: pinned ? String(world.saves.length) : undefined };
    },
  }),
}));

const listOf = (worker: string): Project[] =>
  Object.entries(world.workers[worker]!).map(([id, place]) => ({
    ...{ id, name: id, path: '/r/' + id, createdAt: '', lastOpenedAt: '' },
    ...place,
  }));
const list = (worker: string) => act(async () => takeProjectChoices(worker, listOf(worker), performance.now()));
const prefs = () => useSidebarPrefs.getState();
const placed = (worker: string, id: string) => {
  const { pinnedAt, hidden = false } = world.workers[worker]![id]!;
  return { pinned: pinnedAt !== undefined, hidden };
};

beforeEach(() => {
  localStorage.clear();
  useSidebarPrefs.setState(useSidebarPrefs.getInitialState());
  resetProjectsStore();
  setActiveDaemon({ id: 'mac', kind: 'local', label: 'Mac', baseUrl: 'http://127.0.0.1:0', token: null });
  world.workers = { mac: { shop: {}, blog: {}, attic: {} }, studio: { studioShop: {} } };
  world.offline.clear();
  world.saves = [];
  vi.mocked(getProjects).mockImplementation(async () => listOf('mac'));
});

it('brings the choices this window already had to the worker, in the order of the pins', async () => {
  useSidebarPrefs.setState({ pinnedProjects: ['shop', 'blog'], hiddenProjects: ['attic'] });
  renderHook(() => useProjectChoices(1));
  await act(() => reloadProjects(1));
  await waitFor(() => expect(placed('mac', 'attic')).toEqual({ pinned: false, hidden: true }));
  expect(world.saves.filter((id) => id !== 'attic')).toEqual(['shop', 'blog']);
  expect(prefs().pinnedProjects).toEqual(['shop', 'blog']);
});

it('follows a change made on the phone, and sends one made here', async () => {
  renderHook(() => useProjectChoices(1));
  await act(() => reloadProjects(1));
  world.workers.mac!.shop = { pinnedAt: '1' };
  world.workers.mac!.blog = { hidden: true };
  await act(() => reloadProjects(1));
  expect(prefs().pinnedProjects).toEqual(['shop']);
  expect(prefs().hiddenProjects).toEqual(['blog']);
  expect(world.saves).toEqual([]);

  await act(async () => prefs().setProjectPinned('shop', false));
  expect(placed('mac', 'shop').pinned).toBe(false);
  await act(() => reloadProjects(1));
  expect(prefs().pinnedProjects).toEqual([]);
});

it('keeps a choice made while a worker was away, and gives every copy of the project the same one', async () => {
  renderHook(() => useProjectChoices(1));
  act(() => prefs().joinProjects([['shop', 'studioShop']]));
  await list('mac');
  await list('studio');
  world.offline.add('studio');
  await act(async () => prefs().setProjectsHidden(['shop'], true));
  expect([placed('mac', 'shop').hidden, placed('studio', 'studioShop').hidden]).toEqual([true, false]);

  world.offline.clear();
  await list('studio');
  expect(prefs().hiddenProjects).toEqual(expect.arrayContaining(['shop', 'studioShop']));
  await waitFor(() => expect(placed('studio', 'studioShop').hidden).toBe(true));

  world.workers.studio!.studioShop = {};
  await list('studio');
  await waitFor(() => expect(placed('mac', 'shop').hidden).toBe(false));
});

it('ignores a list that was asked for before the change it lacks', async () => {
  renderHook(() => useProjectChoices(1));
  await list('mac');
  const [old, asked] = [listOf('mac'), performance.now()];
  await act(async () => prefs().setProjectPinned('shop', true));
  await act(async () => takeProjectChoices('mac', old, asked));
  expect(prefs().pinnedProjects).toEqual(['shop']);
});

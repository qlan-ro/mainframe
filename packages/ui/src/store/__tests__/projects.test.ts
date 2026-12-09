// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/api/projects', () => ({ getProjects: vi.fn() }));

import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { getProjects } from '@/lib/api/projects';
import { useProjectsStore, reloadProjects, removeProjectFromList, resetProjectsStore } from '../projects.js';

const mockGetProjects = vi.mocked(getProjects);

const project = (id: string) => ({ id, name: id, path: `/r/${id}`, createdAt: '', lastOpenedAt: '' });

describe('ui projects store', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    resetProjectsStore();
  });

  it('marks the list as listed only once the daemon answers, then applies and edits it', async () => {
    mockGetProjects.mockRejectedValueOnce(new Error('daemon down'));
    await reloadProjects(31415);
    expect(useProjectsStore.getState()).toMatchObject({ projects: [], listed: false, loading: false });

    mockGetProjects.mockResolvedValueOnce([project('p1'), project('p2')]);
    await reloadProjects(31415);
    expect(mockGetProjects).toHaveBeenLastCalledWith(31415);
    expect(useProjectsStore.getState()).toMatchObject({ listed: true, loading: false });
    removeProjectFromList('p1');
    expect(useProjectsStore.getState().projects.map((p) => p.id)).toEqual(['p2']);
  });

  it('applies only the most recently-issued reload, even if an earlier one resolves last', async () => {
    // Different ports so the second call can't dedupe onto the first's in-flight request.
    let resolveFirst: (list: ReturnType<typeof project>[]) => void = () => undefined;
    mockGetProjects.mockImplementationOnce(
      () =>
        new Promise((res) => {
          resolveFirst = res;
        }),
    );
    const first = reloadProjects(31415);

    mockGetProjects.mockResolvedValueOnce([project('p2')]);
    const second = reloadProjects(31416);
    await second;
    expect(useProjectsStore.getState().projects.map((p) => p.id)).toEqual(['p2']);

    resolveFirst([project('p1')]);
    await first;
    // The stale first response must not overwrite the newer second one.
    expect(useProjectsStore.getState().projects.map((p) => p.id)).toEqual(['p2']);
  });

  it('loads independently when two daemons use the same port', async () => {
    const original = getActiveDaemon();
    let resolveFirst!: (list: ReturnType<typeof project>[]) => void;
    mockGetProjects.mockImplementationOnce(() => new Promise((resolve) => (resolveFirst = resolve)));
    const first = reloadProjects(1);

    try {
      setActiveDaemon({ ...original, id: 'another-daemon', kind: 'remote' });
      mockGetProjects.mockResolvedValueOnce([project('current')]);
      const second = reloadProjects(1);
      resolveFirst([project('stale')]);
      await Promise.all([first, second]);
      expect(mockGetProjects).toHaveBeenCalledTimes(2);
      expect(useProjectsStore.getState().projects).toEqual([project('current')]);
    } finally {
      setActiveDaemon(original);
    }
  });

  it('does not flip loading back to true for a reload issued after the initial load settled', async () => {
    // `loading` means "the initial load hasn't resolved yet" — a component gated on
    // it (e.g. ChatSurface's first-run hero) must not see it bounce back to true on
    // every later reload, or a fresh mount of that same gate re-fires its own reload
    // and the two flip each other forever (the sessions-draft.spec.ts regression).
    mockGetProjects.mockResolvedValueOnce([project('p1')]);
    await reloadProjects(31415);
    expect(useProjectsStore.getState().loading).toBe(false);

    let resolveSecond: (list: ReturnType<typeof project>[]) => void = () => undefined;
    mockGetProjects.mockImplementationOnce(
      () =>
        new Promise((res) => {
          resolveSecond = res;
        }),
    );
    const second = reloadProjects(31415);
    expect(useProjectsStore.getState().loading).toBe(false);
    const overlapping = reloadProjects(31415);
    expect(mockGetProjects).toHaveBeenCalledTimes(2);

    resolveSecond([project('p2')]);
    await Promise.all([second, overlapping]);
    expect(useProjectsStore.getState().loading).toBe(false);
  });
});

/** The project a modal opens on, and keeps while it is open. Runs on the real sidebar filter store. */
import { beforeEach, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { useSessionFilters } from '@/store/session-filters';

const sources = vi.hoisted(() => ({ projects: [] as { id: string }[], session: null as string | null }));
const { reloadProjects } = vi.hoisted(() => ({ reloadProjects: vi.fn() }));
vi.mock('@/features/sessions/use-projects', () => ({
  useProjects: () => ({ projects: sources.projects, reloadProjects }),
}));
vi.mock('@/features/sessions/use-active-identity', () => ({
  useActiveIdentity: () => ({ projectId: sources.session }),
}));

import { useModalProjectScope } from '../use-modal-project-scope';

const FILTER_KEY = 'mf:filterProjectIds::local';
const list = (...ids: string[]) => ids.map((id) => ({ id }));
const filterOn = (...ids: string[]) => useSessionFilters.setState({ filterProjectIds: new Set(ids) });

beforeEach(() => {
  setActiveDaemon({ id: 'local', kind: 'local', label: 'Local', baseUrl: 'http://127.0.0.1:0', token: null });
  filterOn();
  Object.assign(sources, { projects: list('a', 'b'), session: null });
  reloadProjects.mockClear();
});

function openModal() {
  const { result, rerender } = renderHook(({ open }) => useModalProjectScope(open), { initialProps: { open: true } });
  return { scope: () => result.current, setOpen: (open: boolean) => rerender({ open }) };
}

it.each([
  ['the sidebar filter', ['a'], 'b', list('a', 'b'), 'a'],
  ['the session under a filter that names two projects', ['a', 'b'], 'b', list('a', 'b'), 'b'],
  ['the session under a filter on a deleted project', ['gone'], 'b', list('a', 'b'), 'b'],
  ['the session without a filter', [], 'b', list('a', 'b'), 'b'],
  ['the only project', [], null, list('only'), 'only'],
  ['none of several projects', [], null, list('a', 'b'), null],
  ['none when the session project is deleted', [], 'gone', list('a', 'b'), null],
  ['none without projects', [], null, [], null],
])('opens on %s', (_source, filter, session, projects, expected) => {
  filterOn(...filter);
  Object.assign(sources, { projects, session });
  expect(openModal().scope().projectId).toBe(expected);
});

it.each([
  ['filter', () => filterOn('a'), () => filterOn('b')],
  ['active session', () => (sources.session = 'a'), () => (sources.session = 'b')],
])('stays on its project when the %s changes, and takes the new one on the next open', (_source, before, after) => {
  before();
  const { scope, setOpen } = openModal();
  expect(scope().projectId).toBe('a');
  act(() => void after());
  setOpen(true);
  expect(scope().projectId).toBe('a');

  setOpen(false);
  expect(scope().projectId).toBeNull();
  setOpen(true);
  expect(scope().projectId).toBe('b');
});

it('keeps a pick through a fresher project list until it closes, and leaves the sidebar filter alone', () => {
  act(() => useSessionFilters.getState().toggleFilterProject('a'));
  const { scope, setOpen } = openModal();
  act(() => scope().setProjectId('b'));
  sources.projects = list('a', 'b');
  setOpen(true);
  expect(scope().projectId).toBe('b');
  expect(useSessionFilters.getState().filterProjectIds).toEqual(new Set(['a']));
  expect(localStorage.getItem(FILTER_KEY)).toBe('["a"]');

  setOpen(false);
  setOpen(true);
  expect(scope().projectId).toBe('a');
});

it('reloads the projects once per open, and seeds once from the list that answers, as the sidebar stood then', () => {
  filterOn('new');
  const { scope, setOpen } = openModal();
  expect(scope().projectId).toBeNull();
  expect(reloadProjects).toHaveBeenCalledTimes(1);

  act(() => filterOn('b'));
  sources.projects = list('a', 'b', 'new');
  setOpen(true);
  expect(scope().projectId).toBe('new');
  setOpen(true);
  expect(scope().projectId).toBe('new');
  expect(reloadProjects).toHaveBeenCalledTimes(1);

  setOpen(false);
  setOpen(true);
  expect(reloadProjects).toHaveBeenCalledTimes(2);
});

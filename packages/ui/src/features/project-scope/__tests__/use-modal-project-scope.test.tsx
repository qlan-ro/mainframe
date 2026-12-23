/** The project a modal opens on, and keeps while it is open. */
import { beforeEach, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

const sources = vi.hoisted(() => ({ projects: [] as { id: string }[], session: null as string | null }));
const { reloadProjects } = vi.hoisted(() => ({ reloadProjects: vi.fn() }));
vi.mock('@/features/sessions/use-projects', () => ({
  useProjects: () => ({ projects: sources.projects, reloadProjects }),
}));
vi.mock('@/features/sessions/use-active-identity', () => ({
  useActiveIdentity: () => ({ projectId: sources.session }),
}));

import { useModalProjectScope } from '../use-modal-project-scope';

const list = (...ids: string[]) => ids.map((id) => ({ id }));

beforeEach(() => {
  Object.assign(sources, { projects: list('a', 'b'), session: null });
  reloadProjects.mockClear();
});

function openModal() {
  const { result, rerender } = renderHook(({ open }) => useModalProjectScope(open), { initialProps: { open: true } });
  return { scope: () => result.current, setOpen: (open: boolean) => rerender({ open }) };
}

it.each([
  ["the session's project", 'b', list('a', 'b'), 'b'],
  ['the only project', null, list('only'), 'only'],
  ['none of several projects', null, list('a', 'b'), null],
  ['none when the session project is deleted', 'gone', list('a', 'b'), null],
  ['none without projects', null, [], null],
])('opens on %s', (_source, session, projects, expected) => {
  Object.assign(sources, { projects, session });
  expect(openModal().scope().projectId).toBe(expected);
});

it('stays on its project when the active session changes, and takes the new one on the next open', () => {
  sources.session = 'a';
  const { scope, setOpen } = openModal();
  expect(scope().projectId).toBe('a');
  sources.session = 'b';
  setOpen(true);
  expect(scope().projectId).toBe('a');

  setOpen(false);
  expect(scope().projectId).toBeNull();
  setOpen(true);
  expect(scope().projectId).toBe('b');
});

it('keeps a pick through a fresher project list until it closes', () => {
  sources.session = 'a';
  const { scope, setOpen } = openModal();
  act(() => scope().setProjectId('b'));
  sources.projects = list('a', 'b');
  setOpen(true);
  expect(scope().projectId).toBe('b');

  setOpen(false);
  setOpen(true);
  expect(scope().projectId).toBe('a');
});

it('reloads the projects once per open, and seeds once from the list that answers, as the session stood then', () => {
  sources.session = 'new';
  const { scope, setOpen } = openModal();
  expect(scope().projectId).toBeNull();
  expect(reloadProjects).toHaveBeenCalledTimes(1);

  sources.session = 'b';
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

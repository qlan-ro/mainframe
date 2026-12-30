// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useRecentFiles } from '../use-recent-files';

const getGitStatus = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/git', () => ({ getGitStatus }));

it('lists the first `limit` changed files of the active project, and none without a project', async () => {
  getGitStatus.mockResolvedValue(['a.ts', 'b.ts', 'c.ts', 'd.ts'].map((path) => ({ path, status: 'M' })));
  const { result, rerender } = renderHook(({ project }) => useRecentFiles(31415, project, 'chat-1', undefined, 3), {
    initialProps: { project: null as string | null },
  });
  expect(result.current).toEqual([]);
  expect(getGitStatus).not.toHaveBeenCalled();
  await act(async () => rerender({ project: 'proj-1' }));
  expect(getGitStatus).toHaveBeenCalledExactlyOnceWith(31415, 'proj-1', 'chat-1');
  expect(result.current.map(({ path }) => path)).toEqual(['a.ts', 'b.ts', 'c.ts']);
  rerender({ project: null });
  expect(result.current).toEqual([]);
});

it('hides the files of the folder picked before as soon as another is picked', async () => {
  getGitStatus.mockResolvedValueOnce([{ path: 'a.ts', status: 'M' }]).mockReturnValue(new Promise(() => {}));
  const { result, rerender } = renderHook(({ folder }) => useRecentFiles(31415, 'p', undefined, folder, 3), {
    initialProps: { folder: '/src/web' },
  });
  await act(async () => {});
  expect(result.current).toHaveLength(1);
  rerender({ folder: '/src/api' });
  expect(result.current).toEqual([]);
});

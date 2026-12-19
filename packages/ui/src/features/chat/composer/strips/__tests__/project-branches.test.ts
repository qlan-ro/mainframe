// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import { resetDaemonScopedStores } from '@/features/daemon/reset-daemon-scoped-stores';
import { act, renderHook, waitFor } from '@testing-library/react';

const getGitBranch = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/git', () => ({ getGitBranch }));

import { projectBranchKey, setProjectBranch, useProjectBranch, useProjectBranches } from '../project-branches';

interface ShowProps {
  id: string | null;
  cache?: string | null;
  req?: string;
}

const show = (projectId: string | null = 'p1', cacheFolder?: string | null, requestFolder?: string) =>
  renderHook(({ id, cache, req }: ShowProps) => useProjectBranch(1, id, cache, req), {
    initialProps: { id: projectId, cache: cacheFolder, req: requestFolder } as ShowProps,
  });

beforeEach(() => {
  getGitBranch.mockReset().mockResolvedValue({ branch: 'main' });
  useProjectBranches.setState({ byProject: { other: 'elsewhere' } });
});

it('is unknown until it is read, and shows a checkout made elsewhere on screen', async () => {
  const picker = show();
  const emptyState = show();
  expect(emptyState.result.current.branch).toBeUndefined();
  await waitFor(() => expect(emptyState.result.current.branch).toBe('main'));
  expect(getGitBranch).toHaveBeenLastCalledWith(1, 'p1');

  getGitBranch.mockResolvedValue({ branch: 'feat/x' });
  act(() => picker.result.current.reload());
  await waitFor(() => expect(emptyState.result.current.branch).toBe('feat/x'));
});

it.each<[string, (shown: ReturnType<typeof show>) => void, string | undefined]>([
  ['the daemon changed', () => resetDaemonScopedStores(), undefined],
  ['something newer said', () => setProjectBranch('p1', 'feat/x'), 'feat/x'],
  ['a newer read answered', (shown) => shown.result.current.reload(), 'feat/x'],
  ['another project is shown', (shown) => shown.rerender({ id: 'p2' }), 'feat/x'],
])('does not show an answer that comes after %s', async (_case, supersede, branch) => {
  let answer!: (result: { branch: string }) => void;
  getGitBranch
    .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    .mockResolvedValueOnce({ branch: 'feat/x' });
  const shown = show();
  await act(async () => supersede(shown));
  await act(async () => answer({ branch: 'stale' }));
  expect(shown.result.current.branch).toBe(branch);
});

it('claims no branch after a failed read, and reads nothing without a project', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  show(null);
  expect(getGitBranch).not.toHaveBeenCalled();

  setProjectBranch('p1', 'main');
  getGitBranch.mockRejectedValue(new Error('offline'));
  const shown = show();
  await waitFor(() => expect(shown.result.current.branch).toBeNull());
});

it('keys branches by the actual folder and passes the selected folder to the daemon', async () => {
  getGitBranch.mockImplementation((_port: number, _id: string, scope?: { folder?: string }) =>
    Promise.resolve({ branch: scope?.folder === '/src/layout-print' ? 'layout-print' : 'layout-site' }),
  );
  const shown = show('p1', '/src/layout-site', undefined);
  await waitFor(() => expect(shown.result.current.branch).toBe('layout-site'));
  expect(getGitBranch).toHaveBeenLastCalledWith(1, 'p1');

  shown.rerender({ id: 'p1', cache: '/src/layout-print', req: '/src/layout-print' });
  expect(shown.result.current.branch).toBeUndefined();
  await waitFor(() => expect(shown.result.current.branch).toBe('layout-print'));
  expect(getGitBranch).toHaveBeenLastCalledWith(1, 'p1', { folder: '/src/layout-print' });
  expect(useProjectBranches.getState().byProject[projectBranchKey('p1', '/src/layout-site')]).toBe('layout-site');
  expect(useProjectBranches.getState().byProject[projectBranchKey('p1', '/src/layout-print')]).toBe('layout-print');
});

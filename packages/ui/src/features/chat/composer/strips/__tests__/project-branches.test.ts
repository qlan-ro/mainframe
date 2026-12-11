// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import { resetDaemonScopedStores } from '@/features/daemon/reset-daemon-scoped-stores';
import { act, renderHook, waitFor } from '@testing-library/react';

const getGitBranch = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/git', () => ({ getGitBranch }));

import { setProjectBranch, useProjectBranch, useProjectBranches } from '../project-branches';

const show = (projectId: string | null = 'p1') =>
  renderHook(({ id }) => useProjectBranch(1, id), { initialProps: { id: projectId } });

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

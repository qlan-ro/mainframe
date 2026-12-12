// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { ApiRequestError } from '@/lib/api/http';
import { deleteWorktree, getProjectWorktrees } from '@/lib/api/git';
import { mfToast } from '@/lib/toast';
import { requestGitConfirm } from '../git-confirm';
import { useWorktreeActions } from '../use-worktree-actions';

vi.mock('@/lib/api/git', () => ({ getProjectWorktrees: vi.fn(), deleteWorktree: vi.fn() }));
vi.mock('../git-confirm', () => ({ requestGitConfirm: vi.fn() }));
vi.mock('@/lib/toast', () => ({ mfToast: { success: vi.fn(), error: vi.fn() } }));

const LOST = 'Deleting this worktree would lose work: it has uncommitted changes.';
const loadBranches = vi.fn(async () => {});

async function deleteFeat(): Promise<void> {
  const withBusy = async (fn: () => Promise<void>) => {
    await fn();
    return true;
  };
  const { result } = renderHook(() => useWorktreeActions({ port: 31415, projectId: 'p1', loadBranches, withBusy }));
  await result.current.handleDeleteWorktree('feat', 'feat');
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getProjectWorktrees).mockResolvedValue([{ path: '/repo/.worktrees/feat', branch: 'feat' }] as never);
  vi.mocked(requestGitConfirm).mockResolvedValue(true);
  vi.mocked(deleteWorktree).mockResolvedValue(undefined);
});

it('deletes at once when the daemon has nothing to lose', async () => {
  await deleteFeat();
  expect(deleteWorktree).toHaveBeenCalledExactlyOnceWith(31415, 'p1', '/repo/.worktrees/feat', 'feat', undefined);
  expect(requestGitConfirm).toHaveBeenCalledTimes(1);
  expect(mfToast.success).toHaveBeenCalledTimes(1);
});

it('sends back the losses only after the person has seen them', async () => {
  vi.mocked(deleteWorktree).mockRejectedValueOnce(new ApiRequestError(LOST, [], 409));
  await deleteFeat();
  expect(requestGitConfirm).toHaveBeenLastCalledWith(
    expect.objectContaining({ body: LOST, confirmLabel: 'Delete anyway', destructive: true }),
  );
  expect(deleteWorktree).toHaveBeenLastCalledWith(31415, 'p1', '/repo/.worktrees/feat', 'feat', LOST);
  expect(mfToast.success).toHaveBeenCalledTimes(1);
});

it('asks again when the losses changed while the question was open', async () => {
  const more = `${LOST.slice(0, -1)}; branch feat has commits that no other branch, tag or remote holds.`;
  vi.mocked(deleteWorktree)
    .mockRejectedValueOnce(new ApiRequestError(LOST, [], 409))
    .mockRejectedValueOnce(new ApiRequestError(more, [], 409));
  await deleteFeat();
  expect(requestGitConfirm).toHaveBeenCalledTimes(3);
  expect(requestGitConfirm).toHaveBeenLastCalledWith(expect.objectContaining({ body: more }));
  expect(deleteWorktree).toHaveBeenLastCalledWith(31415, 'p1', '/repo/.worktrees/feat', 'feat', more);
});

it('keeps the worktree when the person declines to lose the work', async () => {
  vi.mocked(deleteWorktree).mockRejectedValueOnce(new ApiRequestError(LOST, [], 409));
  vi.mocked(requestGitConfirm).mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  await deleteFeat();
  expect(deleteWorktree).toHaveBeenCalledTimes(1);
  expect(mfToast.success).not.toHaveBeenCalled();
  expect(loadBranches).not.toHaveBeenCalled();
});

it('does not offer to force a failure that is not about lost work', async () => {
  vi.mocked(deleteWorktree).mockRejectedValueOnce(new ApiRequestError('Worktree path does not exist', [], 400));
  await expect(deleteFeat()).rejects.toThrow('Worktree path does not exist');
  expect(requestGitConfirm).toHaveBeenCalledTimes(1);
  expect(deleteWorktree).toHaveBeenCalledTimes(1);
});

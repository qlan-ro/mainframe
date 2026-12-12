/**
 * Worktree action handlers extracted from useBranchActions to keep files
 * under the 300-line limit.  Composed back in via useBranchActions.
 *
 * handleNewSession is NOT here — it needs the sessions runtime (Task B7).
 */
import { useCallback } from 'react';
import { mfToast } from '@/lib/toast';
import { deleteWorktree } from '@/lib/api/git';
import { ApiRequestError } from '@/lib/api/http';
import { requestGitConfirm } from './git-confirm';
import type { BranchBusy } from './use-branch-busy';

export interface WorktreeActionsProps {
  port: number;
  projectId: string;
  loadBranches: () => Promise<void>;
  withBusy: BranchBusy['withBusy'];
}

export interface WorktreeActions {
  handleDeleteWorktree: (
    worktreeDirName: string,
    worktreePath: string | undefined,
    branchName: string | undefined,
  ) => Promise<boolean>;
}

interface DeleteTarget {
  port: number;
  projectId: string;
  path: string;
  branchName: string | undefined;
  label: string;
}

/** The daemon names the work a delete would lose (409) and loses it only when sent back the token for exactly those losses. */
async function deleteUnlessWorkIsKept(target: DeleteTarget, acknowledged?: string): Promise<boolean> {
  const { port, projectId, path, branchName, label } = target;
  try {
    await deleteWorktree(port, projectId, path, branchName, acknowledged);
    return true;
  } catch (err) {
    if (!(err instanceof ApiRequestError) || err.status !== 409 || !err.confirmToken) throw err;
    const loseWork = await requestGitConfirm({
      title: `Delete ${label} and lose this work?`,
      body: err.message,
      confirmLabel: 'Delete anyway',
      destructive: true,
    });
    return loseWork ? deleteUnlessWorkIsKept(target, err.confirmToken) : false;
  }
}

export function useWorktreeActions({ port, projectId, loadBranches, withBusy }: WorktreeActionsProps): WorktreeActions {
  const handleDeleteWorktree = useCallback(
    async (worktreeDirName: string, worktreePath: string | undefined, branchName: string | undefined) => {
      const label = branchName
        ? `worktree '${worktreeDirName}' (branch: ${branchName})`
        : `worktree '${worktreeDirName}'`;
      if (!worktreePath) {
        mfToast.error(`Could not resolve path for worktree '${worktreeDirName}'`);
        return false;
      }
      const confirmed = await requestGitConfirm({
        title: `Delete ${label}?`,
        body: `Removes ${worktreePath}. This cannot be undone.`,
        confirmLabel: 'Delete',
        destructive: true,
      });
      if (!confirmed) return false;
      return withBusy(async () => {
        const target = { port, projectId, path: worktreePath, branchName, label };
        if (!(await deleteUnlessWorkIsKept(target))) return;
        mfToast.success(`Deleted ${label}`);
        await loadBranches();
      }, `deleteWorktree:${worktreePath}`);
    },
    [port, projectId, loadBranches, withBusy],
  );

  return { handleDeleteWorktree };
}

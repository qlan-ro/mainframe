/**
 * Worktree action handlers extracted from useBranchActions to keep files
 * under the 300-line limit.  Composed back in via useBranchActions.
 *
 * handleNewSession is NOT here — it needs the sessions runtime (Task B7).
 */
import { useCallback } from 'react';
import { mfToast } from '@/lib/toast';
import { getProjectWorktrees, deleteWorktree } from '@/lib/api/git';
import { ApiRequestError } from '@/lib/api/http';
import { requestGitConfirm } from './git-confirm';
import { resolveWorktree } from './worktree-resolve';
import type { BranchBusy } from './use-branch-busy';

export interface WorktreeActionsProps {
  port: number;
  projectId: string;
  loadBranches: () => Promise<void>;
  withBusy: BranchBusy['withBusy'];
}

export interface WorktreeActions {
  handleDeleteWorktree: (worktreeDirName: string, branchName: string | undefined) => Promise<boolean>;
}

interface DeleteTarget {
  port: number;
  projectId: string;
  path: string;
  branchName: string | undefined;
  label: string;
}

/** The daemon names the work a delete would lose (409) and loses it only when sent back the text the person agreed to. */
async function deleteUnlessWorkIsKept(target: DeleteTarget, acknowledged?: string): Promise<boolean> {
  const { port, projectId, path, branchName, label } = target;
  try {
    await deleteWorktree(port, projectId, path, branchName, acknowledged);
    return true;
  } catch (err) {
    if (!(err instanceof ApiRequestError) || err.status !== 409) throw err;
    const loseWork = await requestGitConfirm({
      title: `Delete ${label} and lose this work?`,
      body: err.message,
      confirmLabel: 'Delete anyway',
      destructive: true,
    });
    return loseWork ? deleteUnlessWorkIsKept(target, err.message) : false;
  }
}

export function useWorktreeActions({ port, projectId, loadBranches, withBusy }: WorktreeActionsProps): WorktreeActions {
  const handleDeleteWorktree = useCallback(
    async (worktreeDirName: string, branchName: string | undefined): Promise<boolean> => {
      const label = branchName
        ? `worktree '${worktreeDirName}' (branch: ${branchName})`
        : `worktree '${worktreeDirName}'`;
      const confirmed = await requestGitConfirm({
        title: `Delete ${label}?`,
        body: 'This cannot be undone.',
        confirmLabel: 'Delete',
        destructive: true,
      });
      if (!confirmed) return false;
      return withBusy(async () => {
        const worktrees = await getProjectWorktrees(port, projectId);
        const match = resolveWorktree(worktrees, { dirName: worktreeDirName, branchName });
        if (!match) {
          mfToast.error(`Could not resolve path for worktree '${worktreeDirName}'`);
          return;
        }
        if (!(await deleteUnlessWorkIsKept({ port, projectId, path: match.path, branchName, label }))) return;
        mfToast.success(`Deleted ${label}`);
        await loadBranches();
      }, `deleteWorktree:${worktreeDirName}`);
    },
    [port, projectId, loadBranches, withBusy],
  );

  return { handleDeleteWorktree };
}

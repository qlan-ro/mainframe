/**
 * useBranchActions — server-authoritative per-action handlers for the git
 * branch popover.  All actions go through `withBusy` (from use-branch-busy)
 * so the UI gets a loading state and toast-errors automatically.
 *
 * handleNewSession is NOT here — it needs the sessions runtime (Task B7).
 * handleDelete is a TWO-step confirm: initial "Delete?" then, if the first
 * attempt returns "not-merged", a second "Force delete?" before retrying.
 * handleDeleteWorktree lives in use-worktree-actions to keep this file < 300 lines.
 */
import { useCallback, useMemo } from 'react';
import { mfToast } from '@/lib/toast';
import type { BranchListResult } from '@qlan-ro/mainframe-types';
import {
  getGitStatus,
  gitCheckout,
  gitCreateBranch,
  gitPull,
  gitPush,
  gitPreviewMerge,
  gitMerge,
  gitRebase,
  gitAbort,
  gitRenameBranch,
  gitDeleteBranch,
} from '@/lib/api/git';
import type { GitScope, GitStatusFile } from '@/lib/api/git';
import { useBranchBusy } from './use-branch-busy';
import { useBranchList } from './use-branch-list';
import { requestGitConfirm } from './git-confirm';
import { trackCheckout } from './pending-checkouts';
import { useWorktreeActions } from './use-worktree-actions';

export interface BranchActionsProps {
  port: number;
  projectId: string;
  chatId?: string;
  folder?: string;
}

export interface BranchActions {
  branches: BranchListResult | null;
  conflictFiles: GitStatusFile[];
  busy: boolean;
  busyAction: string | null;
  loadBranches: (options?: { quiet?: boolean }) => Promise<void>;
  /** False when git refused the switch or the user declined it. */
  handleCheckout: (branch: string) => Promise<boolean>;
  handlePull: (branch: string) => Promise<boolean>;
  handlePush: (branch: string) => Promise<boolean>;
  handleMerge: (branch: string, preview?: (files: string[]) => void) => Promise<boolean>;
  handleRebase: (branch: string) => Promise<boolean>;
  handleRename: (oldName: string, newName: string) => Promise<boolean>;
  handleDelete: (branch: string, isRemote?: boolean) => Promise<boolean>;
  handleDeleteWorktree: (
    worktreeDirName: string,
    worktreePath: string | undefined,
    branchName: string | undefined,
  ) => Promise<boolean>;
  handleAbort: () => Promise<boolean>;
  handleCreateBranch: (name: string, startPoint: string) => Promise<void>;
}

export function useBranchActions({ port, projectId, chatId, folder }: BranchActionsProps): BranchActions {
  const scope = useMemo<string | GitScope | undefined>(() => (folder ? { folder } : chatId), [folder, chatId]);
  const { branches, conflictFiles, loadBranches } = useBranchList({ port, projectId, chatId, folder });
  const { busy, busyAction, withBusy } = useBranchBusy();

  // loadBranches is NOT called automatically on mount — the BranchPopover gates
  // it behind the `open` state so closed popovers never fire git fetches.

  const { handleDeleteWorktree } = useWorktreeActions({ port, projectId, chatId, folder, loadBranches, withBusy });

  const confirmDirtyTree = useCallback(async (): Promise<boolean> => {
    const files = await getGitStatus(port, projectId, scope);
    if (files.length === 0) return true;
    return requestGitConfirm({
      title: 'Uncommitted changes',
      body: 'You have uncommitted changes. Continue?',
      confirmLabel: 'Continue',
    });
  }, [port, projectId, scope]);

  const handleCheckout = useCallback(
    (branch: string) => {
      const checkout = async (): Promise<boolean> => {
        let switched = false;
        await withBusy(async () => {
          if (!(await confirmDirtyTree())) return;
          await gitCheckout(port, projectId, branch, scope);
          switched = true;
          mfToast.success(`Switched to ${branch}`);
          await loadBranches();
        });
        return switched;
      };
      return chatId ? checkout() : trackCheckout(projectId, checkout);
    },
    [port, projectId, chatId, scope, confirmDirtyTree, loadBranches, withBusy],
  );

  const handlePull = useCallback(
    async (branch: string) =>
      withBusy(async () => {
        const info = branches?.local.find((b) => b.name === branch);
        const slashIdx = info?.tracking?.indexOf('/') ?? -1;
        const remote = slashIdx > 0 ? info!.tracking!.slice(0, slashIdx) : undefined;
        const remoteBranch = slashIdx > 0 ? info!.tracking!.slice(slashIdx + 1) : undefined;
        if (!remote || !remoteBranch) {
          mfToast.error(`No tracking remote for ${branch}`);
          return;
        }
        const scopeOpts = folder ? { folder } : { chatId };
        const result = await gitPull(port, projectId, {
          remote,
          branch: remoteBranch,
          localBranch: branch,
          ...scopeOpts,
        });
        if (result.status === 'conflict') {
          mfToast.error('Pull resulted in conflicts');
        } else if (result.status === 'up-to-date') {
          mfToast.info('Already up to date');
        } else {
          const { changes } = result.summary;
          mfToast.success(changes > 0 ? `Pulled ${changes} changes` : `Updated ${branch}`);
        }
        await loadBranches();
      }),
    [port, projectId, chatId, folder, branches, loadBranches, withBusy],
  );

  const handlePush = useCallback(
    async (branch: string) =>
      withBusy(async () => {
        const scopeOpts = folder ? { folder } : { chatId };
        const result = await gitPush(port, projectId, { branch, ...scopeOpts });
        if (result.status === 'rejected') {
          mfToast.error(`Push rejected: ${result.message}`);
        } else {
          mfToast.success(`Pushed to ${result.remote}/${result.remoteBranch}`);
          await loadBranches();
        }
      }),
    [port, projectId, chatId, folder, loadBranches, withBusy],
  );

  const handleMerge = useCallback(
    async (branch: string, preview?: (files: string[]) => void) =>
      withBusy(async () => {
        if (preview) {
          const files = await gitPreviewMerge(port, projectId, branch, scope);
          if (files.length) {
            preview(files);
            return;
          }
          const dirty = await getGitStatus(port, projectId, scope);
          if (
            dirty.length &&
            !(await requestGitConfirm({
              title: `Merge ${branch} into ${branches?.current}?`,
              body: `The branches have no conflicts. You have ${dirty.length} uncommitted file${dirty.length === 1 ? '' : 's'}. Git may stop if the merge would overwrite your work.`,
              confirmLabel: 'Merge',
            }))
          )
            return;
        }
        const result = await gitMerge(port, projectId, branch, scope);
        if (result.status !== 'conflict') {
          const { insertions, deletions } = result.summary;
          const detail = insertions || deletions ? `+${insertions} -${deletions}` : undefined;
          mfToast.success(`Merged ${branch}${detail ? ` (${detail})` : ''}`);
        }
        await loadBranches();
      }),
    [port, projectId, scope, branches?.current, loadBranches, withBusy],
  );

  const handleRebase = useCallback(
    async (branch: string) =>
      withBusy(async () => {
        if (!(await confirmDirtyTree())) return;
        try {
          const result = await gitRebase(port, projectId, branch, scope);
          if (result.status !== 'conflict') mfToast.success('Rebase complete');
        } finally {
          // A rebase that stops without a conflict fails the request and is still in progress.
          await loadBranches();
        }
      }),
    [port, projectId, scope, confirmDirtyTree, loadBranches, withBusy],
  );

  const handleRename = useCallback(
    async (oldName: string, newName: string) =>
      withBusy(async () => {
        await gitRenameBranch(port, projectId, oldName, newName, scope);
        mfToast.success(`Renamed to ${newName}`);
        await loadBranches();
      }),
    [port, projectId, scope, loadBranches, withBusy],
  );

  const handleDelete = useCallback(
    async (branch: string, isRemote?: boolean): Promise<boolean> => {
      const label = isRemote ? `remote branch '${branch}'` : `branch '${branch}'`;
      const confirmed = await requestGitConfirm({
        title: `Delete ${label}?`,
        confirmLabel: 'Delete',
        destructive: true,
      });
      if (!confirmed) return false;
      return withBusy(async () => {
        const scopeOpts = folder ? { folder } : { chatId };
        const result = await gitDeleteBranch(port, projectId, branch, { remote: isRemote, ...scopeOpts });
        if (result.status === 'is-current') {
          mfToast.error(result.message);
          return;
        }
        if (result.status === 'not-merged') {
          const force = await requestGitConfirm({
            title: `Force delete ${label}?`,
            body: result.message,
            confirmLabel: 'Force delete',
            destructive: true,
          });
          if (!force) return;
          await gitDeleteBranch(port, projectId, branch, { force: true, remote: isRemote, ...scopeOpts });
          mfToast.success(`Deleted ${label}`);
        } else {
          mfToast.success(`Deleted ${label}`);
        }
        await loadBranches();
      });
    },
    [port, projectId, chatId, folder, loadBranches, withBusy],
  );

  const handleAbort = useCallback(
    async () =>
      withBusy(async () => {
        const { aborted } = await gitAbort(port, projectId, scope);
        if (aborted) mfToast.success('Aborted');
        else mfToast.info('No merge or rebase in progress');
        await loadBranches();
      }, 'abort'),
    [port, projectId, scope, loadBranches, withBusy],
  );

  const handleCreateBranch = useCallback(
    async (name: string, startPoint: string) => {
      await gitCreateBranch(port, projectId, name, startPoint, scope);
      mfToast.success(`Created ${name}`);
      await loadBranches();
    },
    [port, projectId, scope, loadBranches],
  );

  return {
    branches,
    conflictFiles,
    busy,
    busyAction,
    loadBranches,
    handleCheckout,
    handlePull,
    handlePush,
    handleMerge,
    handleRebase,
    handleRename,
    handleDelete,
    handleDeleteWorktree,
    handleAbort,
    handleCreateBranch,
  };
}

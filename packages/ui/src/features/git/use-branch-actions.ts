import { failureDetails } from '@/lib/toast-failure';
import { useCallback, useMemo, useState } from 'react';
import { mfToast } from '@/lib/toast';
import type { BranchListResult, ConflictFile } from '@qlan-ro/mainframe-types';
import {
  getGitStatus,
  gitCheckout,
  gitCreateBranch,
  gitPull,
  gitPush,
  gitRebase,
  gitAbort,
  gitRenameBranch,
} from '@/lib/api/git';
import type { GitScope, GitStatusFile } from '@/lib/api/git';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useBranchBusy } from './use-branch-busy';
import { useBranchList } from './use-branch-list';
import { gitReason, requestGitConfirm } from './git-confirm';
import { trackCheckout } from './pending-checkouts';
import { useDeleteBranch, type DeleteBranch } from './use-delete-branch';
import { useMergeAction } from './use-merge-action';
import { toastConflicts, type MenuView } from './use-menu-view';
import { useWorktreeActions } from './use-worktree-actions';

export interface PushRejection {
  branch: string;
  reason: string;
  dismiss: () => void;
}

export interface BranchActionsProps {
  port: number;
  projectId: string;
  chatId?: string;
  folder?: string;
}

interface MenuActionsProps extends BranchActionsProps {
  /** Where the menu that shows their results is. */
  menu?: MenuView;
}

export interface BranchActions {
  branches: BranchListResult | null;
  conflictFiles: GitStatusFile[];
  busy: boolean;
  loadBranches: (options?: { quiet?: boolean }) => Promise<void>;
  /** False when git refused the switch or the user declined it. */
  handleCheckout: (branch: string) => Promise<boolean>;
  handlePull: (branch: string) => Promise<boolean>;
  handlePush: (branch: string) => Promise<void>;
  rejection?: PushRejection;
  handleMerge: (branch: string, preview?: (files: ConflictFile[]) => void) => Promise<boolean>;
  handleRebase: (branch: string) => Promise<boolean>;
  /** Rejects with a reason for the field. */
  handleRename: (oldName: string, newName: string) => Promise<void>;
  handleDelete: DeleteBranch;
  handleDeleteWorktree: (
    worktreeDirName: string,
    worktreePath: string | undefined,
    branchName: string | undefined,
    anchor?: HTMLElement,
  ) => Promise<boolean>;
  /** Rejects with a reason for the question. */
  handleAbort: () => Promise<void>;
  handleCreateBranch: (name: string, startPoint: string) => Promise<void>;
}

export function useBranchActions({ port, projectId, chatId, folder, menu }: MenuActionsProps): BranchActions {
  const scope = useMemo<string | GitScope | undefined>(() => (folder ? { folder } : chatId), [folder, chatId]);
  const { branches, conflictFiles, loadBranches } = useBranchList({ port, projectId, chatId, folder });
  const { busy, runBusy, withBusy } = useBranchBusy();

  // loadBranches is NOT called automatically on mount — the BranchPopover gates
  // it behind the `open` state so closed popovers never fire git fetches.

  const { handleDeleteWorktree } = useWorktreeActions({ port, projectId, chatId, folder, loadBranches, runBusy });

  const confirmDirtyTree = useCallback(
    async (question: { title: string; name: string; confirmLabel: string }): Promise<boolean> => {
      const worker = getActiveDaemon().id;
      const files = await getGitStatus(port, projectId, scope);
      if (getActiveDaemon().id !== worker) return false;
      if (files.length === 0) return true;
      return requestGitConfirm({
        ...question,
        body: `You have ${files.length} uncommitted file${files.length === 1 ? '' : 's'}. Git stops if this would overwrite your work.`,
      });
    },
    [port, projectId, scope],
  );

  const handleCheckout = useCallback(
    (branch: string) => {
      const checkout = async (): Promise<boolean> => {
        let switched = false;
        await withBusy(`Couldn’t switch to ${branch}`, async () => {
          const question = { title: 'Switch to this branch?', name: branch, confirmLabel: 'Switch branch' };
          if (!(await confirmDirtyTree(question))) return;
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
      withBusy(`Couldn’t pull ${branch}`, async () => {
        const info = branches?.local.find((b) => b.name === branch);
        const slashIdx = info?.tracking?.indexOf('/') ?? -1;
        const remote = slashIdx > 0 ? info!.tracking!.slice(0, slashIdx) : undefined;
        const remoteBranch = slashIdx > 0 ? info!.tracking!.slice(slashIdx + 1) : undefined;
        if (!remote || !remoteBranch) {
          mfToast.error(`Couldn’t pull ${branch}`, { description: 'It isn’t linked to a branch on the remote.' });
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
          mfToast.error('Pull stopped at conflicts', { description: 'The same lines changed here and on the remote.' });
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

  const [rejection, setRejection] = useState<BranchActions['rejection']>();
  const handlePush = useCallback(
    async (branch: string) => {
      setRejection(undefined);
      await runBusy(async () => {
        const scopeOpts = folder ? { folder } : { chatId };
        const result = await gitPush(port, projectId, { branch, ...scopeOpts });
        if (result.status === 'rejected') throw new Error(result.message);
        mfToast.success(`Pushed to ${result.remote}/${result.remoteBranch}`);
        await loadBranches();
      }).catch((error) => {
        const failure = failureDetails(error, 'The remote didn’t accept the push.');
        if (menu?.() !== 'open') mfToast.error(`Couldn’t push ${branch}`, failure);
        setRejection({ branch, reason: failure.description, dismiss: () => setRejection(undefined) });
      });
    },
    [port, projectId, chatId, folder, menu, loadBranches, runBusy],
  );

  const current = branches?.current;
  const handleMerge = useMergeAction({ port, projectId, scope, current, menu, loadBranches, withBusy });

  const handleRebase = useCallback(
    async (branch: string) =>
      withBusy(`Couldn’t rebase onto ${branch}`, async () => {
        const question = { title: 'Rebase onto this branch?', name: branch, confirmLabel: 'Rebase' };
        if (!(await confirmDirtyTree(question))) return;
        try {
          const result = await gitRebase(port, projectId, branch, scope);
          if (result.status !== 'conflict') mfToast.success('Rebase complete');
          else if (menu?.() === 'gone') toastConflicts('Rebase', branch);
        } finally {
          // A rebase that stops without a conflict fails the request and is still in progress.
          await loadBranches();
        }
      }),
    [port, projectId, scope, menu, confirmDirtyTree, loadBranches, withBusy],
  );

  const handleRename = useCallback(
    (oldName: string, newName: string) =>
      runBusy(async () => {
        await gitRenameBranch(port, projectId, oldName, newName, scope);
        mfToast.success(`Renamed to ${newName}`);
        await loadBranches();
      }).catch(gitReason),
    [port, projectId, scope, loadBranches, runBusy],
  );

  const handleDelete = useDeleteBranch({ port, projectId, chatId, folder, loadBranches, runBusy });

  const handleAbort = useCallback(
    () =>
      runBusy(async () => {
        const { aborted } = await gitAbort(port, projectId, scope);
        if (aborted) mfToast.success('Aborted');
        else mfToast.info('No merge or rebase in progress');
        await loadBranches();
      }).catch(gitReason),
    [port, projectId, scope, loadBranches, runBusy],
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
    loadBranches,
    handleCheckout,
    handlePull,
    handlePush,
    rejection,
    handleMerge,
    handleRebase,
    handleRename,
    handleDelete,
    handleDeleteWorktree,
    handleAbort,
    handleCreateBranch,
  };
}

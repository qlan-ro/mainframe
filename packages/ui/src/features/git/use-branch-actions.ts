import { failureDetails } from '@/lib/toast-failure';
import { useCallback, useMemo, useState } from 'react';
import { failureNotice } from '@/lib/failure-notice';
import { mfToast } from '@/lib/toast';
import type { BranchListResult, ConflictFile } from '@qlan-ro/mainframe-types';
import { gitCreateBranch, gitPull, gitPush, gitAbort, gitRenameBranch } from '@/lib/api/git';
import type { GitScope, GitStatusFile } from '@/lib/api/git';
import { useBranchBusy } from './use-branch-busy';
import { useBranchList } from './use-branch-list';
import { gitReason } from './git-confirm';
import { useCheckout } from './use-checkout';
import { useDeleteBranch, type DeleteBranch } from './use-delete-branch';
import { useMergeAction } from './use-merge-action';
import { useRebaseAction } from './use-rebase-action';
import type { MenuView } from './use-menu-view';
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
  /** The branch now, when the caller knows it before the list has loaded. */
  current?: string | null;
  onSwitchedBack?: () => void;
}

export interface BranchActions {
  branches: BranchListResult | null;
  conflictFiles: GitStatusFile[];
  busy: boolean;
  loadBranches: (options?: { quiet?: boolean }) => Promise<void>;
  /** False when git refused the switch. */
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

export function useBranchActions(props: MenuActionsProps): BranchActions {
  const { port, projectId, chatId, folder, menu, onSwitchedBack } = props;
  const scope = useMemo<string | GitScope | undefined>(() => (folder ? { folder } : chatId), [folder, chatId]);
  const { branches, conflictFiles, loadBranches } = useBranchList({ port, projectId, chatId, folder });
  const { busy, runBusy, withBusy } = useBranchBusy();

  // loadBranches is NOT called automatically on mount — the BranchPopover gates
  // it behind the `open` state so closed popovers never fire git fetches.

  const { handleDeleteWorktree } = useWorktreeActions({ port, projectId, chatId, folder, loadBranches, runBusy });

  const current = branches?.current ?? props.current ?? undefined;
  const handleCheckout = useCheckout({
    port,
    projectId,
    chatId,
    scope,
    current,
    onSwitchedBack,
    loadBranches,
    withBusy,
  });

  const handlePull = useCallback(
    async (branch: string) => {
      const failed = failureNotice('pull', projectId, folder, branch);
      return withBusy(
        `Couldn’t pull ${branch}`,
        async () => {
          const info = branches?.local.find((b) => b.name === branch);
          const slashIdx = info?.tracking?.indexOf('/') ?? -1;
          const remote = slashIdx > 0 ? info!.tracking!.slice(0, slashIdx) : undefined;
          const remoteBranch = slashIdx > 0 ? info!.tracking!.slice(slashIdx + 1) : undefined;
          if (!remote || !remoteBranch) {
            mfToast.error(`Couldn’t pull ${branch}`, {
              id: failed.id,
              description: 'It isn’t linked to a branch on the remote.',
            });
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
            mfToast.error('Pull stopped at conflicts', {
              id: failed.id,
              description: 'The same lines changed here and on the remote.',
            });
            return void (await loadBranches());
          }
          failed.clear();
          if (result.status === 'up-to-date') {
            mfToast.info('Already up to date');
          } else {
            const { changes } = result.summary;
            mfToast.success(changes > 0 ? `Pulled ${changes} changes` : `Updated ${branch}`);
          }
          await loadBranches();
        },
        failed.id,
      );
    },
    [port, projectId, chatId, folder, branches, loadBranches, withBusy],
  );

  const [rejection, setRejection] = useState<BranchActions['rejection']>();
  const handlePush = useCallback(
    async (branch: string) => {
      setRejection(undefined);
      const failed = failureNotice('push', projectId, folder, branch);
      await runBusy(async () => {
        const scopeOpts = folder ? { folder } : { chatId };
        const result = await gitPush(port, projectId, { branch, ...scopeOpts });
        if (result.status === 'rejected') throw new Error(result.message);
        failed.clear();
        mfToast.success(`Pushed to ${result.remote}/${result.remoteBranch}`);
        await loadBranches();
      }).catch((error) => {
        const failure = failureDetails(error, 'The remote didn’t accept the push.');
        if (menu?.() !== 'open') mfToast.error(`Couldn’t push ${branch}`, { id: failed.id, ...failure });
        setRejection({ branch, reason: failure.description, dismiss: () => setRejection(undefined) });
      });
    },
    [port, projectId, chatId, folder, menu, loadBranches, runBusy],
  );

  const handleMerge = useMergeAction({ port, projectId, scope, current, menu, loadBranches, withBusy });

  const handleRebase = useRebaseAction({ port, projectId, scope, menu, loadBranches, withBusy });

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

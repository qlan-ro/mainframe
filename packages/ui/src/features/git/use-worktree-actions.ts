/**
 * Worktree action handlers extracted from useBranchActions to keep files
 * under the 300-line limit.  Composed back in via useBranchActions.
 *
 * handleNewSession is NOT here — it needs the sessions runtime (Task B7).
 */
import { useCallback, useMemo } from 'react';
import type { DeleteWorktreeResult } from '@qlan-ro/mainframe-types';
import { mfToast } from '@/lib/toast';
import { deleteWorktree, type GitScope } from '@/lib/api/git';
import { ApiRequestError } from '@/lib/api/http';
import { unsavedLostWith } from '@/features/shared/confirm-unsaved-files';
import { sessionRows } from '@/features/sessions/runtime/session-rows';
import type { SessionCustom } from '@/features/sessions/view-model/chat-to-thread-custom';
import type { ConfirmRequest } from '@/lib/confirm-bridge';
import { gitReason, requestGitConfirm } from './git-confirm';
import type { BranchBusy } from './use-branch-busy';
import { isSameWorktree } from './same-worktree';

export interface WorktreeActionsProps {
  port: number;
  projectId: string;
  chatId?: string;
  folder?: string;
  loadBranches: (options?: { quiet?: boolean }) => Promise<void>;
  runBusy: BranchBusy['runBusy'];
}

export interface WorktreeActions {
  handleDeleteWorktree: (
    worktreeDirName: string,
    worktreePath: string | undefined,
    branchName: string | undefined,
    anchor?: HTMLElement,
  ) => Promise<boolean>;
}

/** The paths its sessions, and so their files, know the worktree by. */
function sessionPathsOf(projectId: string, path: string, branch: string | undefined): string[] {
  if (!branch) return [];
  return [...sessionRows.all().values()].flatMap(({ custom }) => {
    const session = custom as Partial<SessionCustom> | undefined;
    const known = session?.worktreePath;
    if (!known || session.projectId !== projectId || session.branchName !== branch) return [];
    return isSameWorktree({ path: known, branch }, { path, branch }) ? [known] : [];
  });
}

interface DeleteTarget {
  port: number;
  projectId: string;
  path: string;
  branchName: string | undefined;
  scope?: string | GitScope;
}

/** The daemon names the work a delete would lose (409) and loses it only when sent back the token for exactly those losses. Null when the person kept the work. */
async function askToDelete(
  target: DeleteTarget,
  question: ConfirmRequest,
  runBusy: BranchBusy['runBusy'],
  acknowledged?: string,
): Promise<DeleteWorktreeResult | null> {
  const { port, projectId, path, branchName, scope } = target;
  let deleted: DeleteWorktreeResult | null = null;
  let losses: ApiRequestError | undefined;
  const action = () =>
    runBusy(async () => {
      deleted =
        scope !== undefined
          ? await deleteWorktree(port, projectId, path, branchName, acknowledged, scope)
          : await deleteWorktree(port, projectId, path, branchName, acknowledged);
    }).catch((error) => {
      if (!(error instanceof ApiRequestError) || error.status !== 409 || !error.confirmToken) gitReason(error);
      losses = error;
    });
  if (!(await requestGitConfirm({ ...question, action }))) return null;
  if (!losses) return deleted;
  const lose = { title: 'Delete it and lose this work?', body: losses.message, confirmLabel: 'Delete anyway' };
  return askToDelete(target, { ...question, ...lose }, runBusy, losses.confirmToken);
}

export function useWorktreeActions({
  port,
  projectId,
  chatId,
  folder,
  loadBranches,
  runBusy,
}: WorktreeActionsProps): WorktreeActions {
  const scope = useMemo<string | GitScope | undefined>(() => (folder ? { folder } : chatId), [folder, chatId]);
  const handleDeleteWorktree = useCallback<WorktreeActions['handleDeleteWorktree']>(
    async (worktreeDirName, worktreePath, branchName, anchor) => {
      if (!worktreePath) {
        mfToast.error(`Couldn’t delete worktree '${worktreeDirName}'`, {
          description: 'Git didn’t return its folder path.',
        });
        return false;
      }
      const unsaved = unsavedLostWith(worktreePath, undefined, sessionPathsOf(projectId, worktreePath, branchName));
      const goes = `Removes ${worktreePath}${branchName ? ` and its branch ${branchName}` : ''}. You can’t undo this.`;
      const deleted = await askToDelete(
        { port, projectId, path: worktreePath, branchName, scope },
        {
          title: 'Delete this worktree?',
          name: worktreeDirName,
          body: [goes, unsaved].filter(Boolean).join(' '),
          confirmLabel: 'Delete worktree',
          pendingLabel: 'Deleting…',
          destructive: true,
          anchor,
        },
        runBusy,
      );
      if (!deleted) return false;
      mfToast.success(`Deleted worktree '${worktreeDirName}'`);
      if (deleted.branchKept && branchName) {
        mfToast.warning(`Kept branch ${branchName}`, {
          description: 'It changed during the delete, or another checkout has it.',
        });
      }
      // Quiet: the session this list belongs to may have run in the deleted worktree.
      await loadBranches({ quiet: true });
      return true;
    },
    [port, projectId, scope, loadBranches, runBusy],
  );

  return { handleDeleteWorktree };
}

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
import { requestGitConfirm } from './git-confirm';
import type { BranchBusy } from './use-branch-busy';

export interface WorktreeActionsProps {
  port: number;
  projectId: string;
  chatId?: string;
  folder?: string;
  loadBranches: (options?: { quiet?: boolean }) => Promise<void>;
  withBusy: BranchBusy['withBusy'];
}

export interface WorktreeActions {
  handleDeleteWorktree: (
    worktreeDirName: string,
    worktreePath: string | undefined,
    branchName: string | undefined,
  ) => Promise<boolean>;
}

const folderName = (path: string) => path.split('/').pop();

/**
 * The paths its sessions, and so their files, know the worktree by. Git names the real path, which
 * differs when the project was opened through a symlink. A branch is checked out in one worktree only.
 */
function sessionPathsOf(projectId: string, path: string, branchName: string | undefined): string[] {
  if (!branchName) return [];
  return [...sessionRows.all().values()].flatMap(({ custom }) => {
    const session = custom as Partial<SessionCustom> | undefined;
    const known = session?.worktreePath;
    const same = session?.projectId === projectId && session.branchName === branchName;
    return known && same && folderName(known) === folderName(path) ? [known] : [];
  });
}

interface DeleteTarget {
  port: number;
  projectId: string;
  path: string;
  branchName: string | undefined;
  label: string;
  scope?: string | GitScope;
}

/** The daemon names the work a delete would lose (409) and loses it only when sent back the token for exactly those losses. Null when the person kept the work. */
async function deleteUnlessWorkIsKept(
  target: DeleteTarget,
  acknowledged?: string,
): Promise<DeleteWorktreeResult | null> {
  const { port, projectId, path, branchName, label, scope } = target;
  try {
    return scope !== undefined
      ? await deleteWorktree(port, projectId, path, branchName, acknowledged, scope)
      : await deleteWorktree(port, projectId, path, branchName, acknowledged);
  } catch (err) {
    if (!(err instanceof ApiRequestError) || err.status !== 409 || !err.confirmToken) throw err;
    const loseWork = await requestGitConfirm({
      title: `Delete ${label} and lose this work?`,
      body: err.message,
      confirmLabel: 'Delete anyway',
      destructive: true,
    });
    return loseWork ? deleteUnlessWorkIsKept(target, err.confirmToken) : null;
  }
}

export function useWorktreeActions({
  port,
  projectId,
  chatId,
  folder,
  loadBranches,
  withBusy,
}: WorktreeActionsProps): WorktreeActions {
  const scope = useMemo<string | GitScope | undefined>(() => (folder ? { folder } : chatId), [folder, chatId]);
  const handleDeleteWorktree = useCallback(
    async (worktreeDirName: string, worktreePath: string | undefined, branchName: string | undefined) => {
      const label = branchName
        ? `worktree '${worktreeDirName}' (branch: ${branchName})`
        : `worktree '${worktreeDirName}'`;
      if (!worktreePath) {
        mfToast.error(`Could not resolve path for worktree '${worktreeDirName}'`);
        return false;
      }
      const unsaved = unsavedLostWith(worktreePath, undefined, sessionPathsOf(projectId, worktreePath, branchName));
      const confirmed = await requestGitConfirm({
        title: `Delete ${label}?`,
        body: [`Removes ${worktreePath}. This cannot be undone.`, unsaved].filter(Boolean).join(' '),
        confirmLabel: 'Delete',
        destructive: true,
      });
      if (!confirmed) return false;
      return withBusy(async () => {
        const target = { port, projectId, path: worktreePath, branchName, label, scope };
        const deleted = await deleteUnlessWorkIsKept(target);
        if (!deleted) return;
        mfToast.success(`Deleted ${label}`);
        if (deleted.branchKept && branchName) {
          mfToast.warning(`Kept branch ${branchName}`, {
            description: 'It changed during the delete, or another checkout has it.',
          });
        }
        // Quiet: the session this list belongs to may have run in the deleted worktree.
        await loadBranches({ quiet: true });
      }, `deleteWorktree:${worktreePath}`);
    },
    [port, projectId, scope, loadBranches, withBusy],
  );

  return { handleDeleteWorktree };
}

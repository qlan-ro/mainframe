/** Deletes a branch from its own question, and asks once more when its commits would be lost. */
import { useCallback } from 'react';
import { gitDeleteBranch } from '@/lib/api/git';
import { mfToast } from '@/lib/toast';
import { gitReason, requestGitConfirm } from './git-confirm';
import type { BranchBusy } from './use-branch-busy';

interface DeleteBranchProps extends Pick<BranchBusy, 'runBusy'> {
  port: number;
  projectId: string;
  chatId?: string;
  folder?: string;
  loadBranches: () => Promise<void>;
}

export type DeleteBranch = (branch: string, isRemote?: boolean, anchor?: HTMLElement) => Promise<boolean>;

export function useDeleteBranch(props: DeleteBranchProps): DeleteBranch {
  const { port, projectId, chatId, folder, loadBranches, runBusy } = props;
  return useCallback(
    async (branch, isRemote, anchor) => {
      const thing = isRemote ? 'remote branch' : 'branch';
      let unmerged = false;
      const remove = (force?: true) => () =>
        runBusy(async () => {
          const scope = folder ? { folder } : { chatId };
          const options = { ...(force && { force }), remote: isRemote, ...scope };
          const result = await gitDeleteBranch(port, projectId, branch, options);
          if (result.status === 'is-current') throw new Error(result.message);
          unmerged = result.status === 'not-merged';
        }).catch(gitReason);
      const question = { name: branch, anchor, destructive: true, pendingLabel: 'Deleting…' };
      const agreed = await requestGitConfirm({
        ...question,
        title: `Delete this ${thing}?`,
        body: isRemote
          ? 'It goes from the remote for everyone. You can’t undo this.'
          : 'If it has commits that aren’t merged, you are asked again. You can’t undo this.',
        confirmLabel: 'Delete branch',
        action: remove(),
      });
      if (!agreed) return false;
      if (unmerged) {
        const lose = await requestGitConfirm({
          ...question,
          title: 'Delete it and lose its commits?',
          body: 'It has commits that aren’t merged into another branch. You can’t undo this.',
          confirmLabel: 'Delete anyway',
          action: remove(true),
        });
        if (!lose) return false;
      }
      mfToast.success(`Deleted ${thing} '${branch}'`);
      await loadBranches();
      return true;
    },
    [port, projectId, chatId, folder, loadBranches, runBusy],
  );
}

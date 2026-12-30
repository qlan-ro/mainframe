import { useCallback } from 'react';
import { getGitStatus, gitRebase, type GitScope } from '@/lib/api/git';
import { errorMessage } from '@/lib/error-message';
import { uncommittedRefusal } from '@/lib/git-refusal';
import { mfToast } from '@/lib/toast';
import { toastConflicts, type MenuView } from './use-menu-view';

interface RebaseProps {
  port: number;
  projectId: string;
  scope: string | GitScope | undefined;
  menu?: MenuView;
  loadBranches: () => Promise<void>;
  withBusy: (title: string, action: () => Promise<void>) => Promise<boolean>;
}

export function useRebaseAction({ port, projectId, scope, menu, loadBranches, withBusy }: RebaseProps) {
  /** True when it said which files stopped the rebase. */
  const nameFilesInTheWay = useCallback(
    async (branch: string, error: unknown): Promise<boolean> => {
      const details = errorMessage(error);
      const files = await getGitStatus(port, projectId, scope).catch(() => []);
      // A file Git doesn't know yet stops no rebase.
      const known = files.filter(({ status }) => status !== '??').map(({ path }) => path);
      const description = uncommittedRefusal(details, known);
      if (description) mfToast.error(`Couldn’t rebase onto ${branch}`, { description, details });
      return description !== undefined;
    },
    [port, projectId, scope],
  );

  return useCallback(
    (branch: string) =>
      withBusy(`Couldn’t rebase onto ${branch}`, async () => {
        try {
          const result = await gitRebase(port, projectId, branch, scope);
          if (result.status !== 'conflict') mfToast.success('Rebase complete');
          else if (menu?.() === 'gone') toastConflicts('Rebase', branch);
        } catch (error) {
          if (!(await nameFilesInTheWay(branch, error))) throw error;
        } finally {
          // A rebase that stops without a conflict fails the request and is still in progress.
          await loadBranches();
        }
      }),
    [port, projectId, scope, menu, nameFilesInTheWay, loadBranches, withBusy],
  );
}

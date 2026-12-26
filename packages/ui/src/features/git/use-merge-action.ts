/** useMergeAction — tries a merge out first when a preview is wanted, then merges. */
import { useCallback } from 'react';
import type { ConflictFile } from '@qlan-ro/mainframe-types';
import { getGitStatus, gitMerge, gitPreviewMerge } from '@/lib/api/git';
import type { GitScope } from '@/lib/api/git';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import { requestGitConfirm } from './git-confirm';

interface MergeActionProps {
  port: number;
  projectId: string;
  scope: string | GitScope | undefined;
  current: string | undefined;
  loadBranches: () => Promise<void>;
  withBusy: (title: string, action: () => Promise<void>) => Promise<boolean>;
}

function confirmUnchecked(
  branch: string,
  current: string | undefined,
  worker: string,
  error: unknown,
): Promise<boolean> {
  const reason = error instanceof Error ? error.message.replace(/\.?$/, '.') : '';
  return requestGitConfirm({
    worker,
    title: `Merge this branch into ${current} without a check?`,
    name: branch,
    body: `Mainframe couldn't check for conflicts first. ${reason} If the merge stops with conflicts, you can resolve them or abort it.`,
    confirmLabel: 'Merge anyway',
  });
}

function confirmDirty(branch: string, current: string | undefined, worker: string, count: number): Promise<boolean> {
  return requestGitConfirm({
    worker,
    title: `Merge this branch into ${current}?`,
    name: branch,
    body: `The branches have no conflicts. You have ${count} uncommitted file${count === 1 ? '' : 's'}. Git may stop if the merge would overwrite your work.`,
    confirmLabel: 'Merge',
  });
}

export function useMergeAction({ port, projectId, scope, current, loadBranches, withBusy }: MergeActionProps) {
  /** True when the merge may start now. */
  const tryOut = useCallback(
    async (branch: string, preview: (files: ConflictFile[]) => void): Promise<boolean> => {
      const worker = getActiveDaemon().id;
      let files: ConflictFile[];
      try {
        files = await gitPreviewMerge(port, projectId, branch, scope);
      } catch (error) {
        console.warn('[git] merge preview failed', error);
        return confirmUnchecked(branch, current, worker, error);
      }
      if (files.length) {
        preview(files);
        return false;
      }
      const dirty = await getGitStatus(port, projectId, scope);
      return dirty.length === 0 || confirmDirty(branch, current, worker, dirty.length);
    },
    [port, projectId, scope, current],
  );

  return useCallback(
    async (branch: string, preview?: (files: ConflictFile[]) => void) =>
      withBusy(`Couldn’t merge ${branch}`, async () => {
        if (preview && !(await tryOut(branch, preview))) return;
        const result = await gitMerge(port, projectId, branch, scope);
        if (result.status !== 'conflict') {
          const { insertions, deletions } = result.summary;
          const detail = insertions || deletions ? `+${insertions} -${deletions}` : undefined;
          mfToast.success(`Merged ${branch}${detail ? ` (${detail})` : ''}`);
        }
        await loadBranches();
      }),
    [port, projectId, scope, tryOut, loadBranches, withBusy],
  );
}

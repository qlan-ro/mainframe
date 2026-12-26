/** useMergeAction — tries a merge out first when a preview is wanted, then merges. */
import { useCallback } from 'react';
import type { ConflictFile } from '@qlan-ro/mainframe-types';
import { getGitStatus, gitMerge, gitPreviewMerge } from '@/lib/api/git';
import type { GitScope } from '@/lib/api/git';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import { requestGitConfirm } from './git-confirm';
import { toastConflicts, type MenuView } from './use-menu-view';

interface MergeActionProps {
  port: number;
  projectId: string;
  scope: string | GitScope | undefined;
  current: string | undefined;
  menu?: MenuView;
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

/** Git merges around uncommitted files, or refuses before it touches anything. */
function confirmDirty(branch: string, current: string | undefined, count: number): Promise<boolean> {
  return requestGitConfirm({
    title: `Merge this branch into ${current}?`,
    name: branch,
    body: `No conflicts. ${count === 1 ? '1 uncommitted file stays as it is' : `${count} uncommitted files stay as they are`}.`,
    confirmLabel: 'Merge',
  });
}

/** In place of the preview, which goes with the menu. */
function toastPreview(branch: string, current: string | undefined): void {
  mfToast.error(`Couldn’t merge ${branch}`, {
    description: `It has conflicts with ${current}. Nothing was merged.`,
  });
}

export function useMergeAction(props: MergeActionProps) {
  const { port, projectId, scope, current, menu, loadBranches, withBusy } = props;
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
      if (getActiveDaemon().id !== worker) return false;
      if (files.length) {
        if (menu?.() === 'gone') toastPreview(branch, current);
        else preview(files);
        return false;
      }
      const dirty = await getGitStatus(port, projectId, scope);
      if (getActiveDaemon().id !== worker) return false;
      return dirty.length === 0 || confirmDirty(branch, current, dirty.length);
    },
    [port, projectId, scope, current, menu],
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
        } else if (menu?.() === 'gone') toastConflicts('Merge', branch);
        await loadBranches();
      }),
    [port, projectId, scope, menu, tryOut, loadBranches, withBusy],
  );
}

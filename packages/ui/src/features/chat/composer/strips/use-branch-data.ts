import { useEffect, useState } from 'react';
import type { BranchListResult } from '@qlan-ro/mainframe-types';
import { getGitBranches, getProjectWorktrees, type WorktreeEntry } from '@/lib/api/git';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { setProjectBranch } from './project-branches';

export interface BranchData {
  branches: BranchListResult | null;
  worktrees: readonly WorktreeEntry[];
  error: string | null;
}

export type BranchRead = BranchData & { retry: () => void };

const NO_BRANCH_DATA: BranchData = { branches: null, worktrees: [], error: null };

/** Branches and worktrees for the selected folder, fetched each time the picker opens. */
export function useBranchData(
  port: number,
  projectId: string,
  selectedFolder: string | undefined,
  actualFolder: string | undefined,
  open: boolean,
): BranchRead {
  const daemonId = getActiveDaemon().id;
  const key = JSON.stringify([daemonId, port, projectId, actualFolder ?? null]);
  const [value, setValue] = useState<{ key: string; data: BranchData }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!open) return;
    let stale = false;
    const branchesReq = selectedFolder
      ? getGitBranches(port, projectId, { folder: selectedFolder })
      : getGitBranches(port, projectId);
    const worktreesReq = selectedFolder
      ? getProjectWorktrees(port, projectId, { folder: selectedFolder })
      : getProjectWorktrees(port, projectId);
    Promise.all([branchesReq, worktreesReq]).then(
      ([branches, worktrees]) => {
        if (stale || getActiveDaemon().id !== daemonId) return;
        setValue({ key, data: { branches, worktrees, error: null } });
        // The menu's answer is the newer one: the strip and the empty state say the same.
        setProjectBranch(projectId, branches.current || null, actualFolder);
      },
      (error: unknown) => {
        if (stale || getActiveDaemon().id !== daemonId) return;
        const message = error instanceof Error ? error.message : 'The worker didn’t answer';
        setValue({ key, data: { ...NO_BRANCH_DATA, error: message } });
      },
    );
    return () => {
      stale = true;
    };
  }, [open, port, projectId, selectedFolder, actualFolder, daemonId, key, attempt]);
  const retry = () => {
    setValue(undefined);
    setAttempt((n) => n + 1);
  };
  return { ...(value?.key === key ? value.data : NO_BRANCH_DATA), retry };
}

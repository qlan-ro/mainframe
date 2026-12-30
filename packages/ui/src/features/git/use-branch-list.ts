import { useCallback, useRef, useState } from 'react';
import type { BranchListResult } from '@qlan-ro/mainframe-types';
import { failureDetails } from '@/lib/toast-failure';
import { mfToast } from '@/lib/toast';
import { getGitBranches, getGitStatus } from '@/lib/api/git';
import type { GitStatusFile } from '@/lib/api/git';

const CONFLICT_STATUSES = new Set(['UU', 'AA', 'DD', 'AU', 'UA', 'UD', 'DU']);

function isConflictStatus(status: string): boolean {
  return CONFLICT_STATUSES.has(status);
}

export interface BranchList {
  branches: BranchListResult | null;
  conflictFiles: GitStatusFile[];
  /** `quiet` skips the error toast, for a reload whose directory may be gone. */
  loadBranches: (options?: { quiet?: boolean }) => Promise<void>;
}

/** The popover's branch list and conflicted files, loaded on demand. */
export function useBranchList({
  port,
  projectId,
  chatId,
  folder,
}: {
  port: number;
  projectId: string;
  chatId?: string;
  folder?: string;
}): BranchList {
  const [branches, setBranches] = useState<BranchListResult | null>(null);
  const [conflictFiles, setConflictFiles] = useState<GitStatusFile[]>([]);

  // Reopen-race guard: close-then-reopen fires a second loadBranches() while
  // the first is still in flight. A superseded call skips applying its
  // result, so a late stale response can never overwrite fresher data.
  const requestIdRef = useRef(0);

  const loadBranches = useCallback(
    async (options?: { quiet?: boolean }) => {
      const requestId = ++requestIdRef.current;
      const isStale = () => requestIdRef.current !== requestId;
      const scope = folder ? { folder } : chatId;
      try {
        const [branchData, statusData] = await Promise.all([
          getGitBranches(port, projectId, scope),
          getGitStatus(port, projectId, scope),
        ]);
        if (isStale()) return;
        setBranches(branchData);
        setConflictFiles(statusData.filter((f) => isConflictStatus(f.status)));
      } catch (err) {
        if (isStale()) return;
        console.warn('[useBranchActions] loadBranches failed', err);
        if (!options?.quiet)
          mfToast.error('Couldn’t load the branches', failureDetails(err, 'Git couldn’t read the branch list.'));
      }
    },
    [port, projectId, chatId, folder],
  );

  return { branches, conflictFiles, loadBranches };
}

import { useEffect, useState } from 'react';
import { gitFetch } from '@/lib/api/git';
import type { BranchActionsProps } from './use-branch-actions';

export function useBranchRefresh(
  { port, projectId, folder, chatId }: BranchActionsProps,
  open: boolean,
  loadBranches: () => Promise<void>,
) {
  const [check, setCheck] = useState<'checking' | 'failed' | 'ready'>('checking');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!open) return;
    let stale = false;
    setCheck('checking');
    const local = window.setTimeout(() => void loadBranches(), 250);
    async function refresh() {
      let failed = false;
      try {
        await gitFetch(port, projectId, undefined, folder ? { folder } : chatId);
      } catch {
        failed = true;
      }
      window.clearTimeout(local);
      if (stale) return;
      await loadBranches();
      if (!stale) setCheck(failed ? 'failed' : 'ready');
    }
    void refresh();
    return () => {
      stale = true;
      window.clearTimeout(local);
    };
  }, [open, attempt, port, projectId, folder, chatId, loadBranches]);

  return { checking: check === 'checking', failed: check === 'failed', retry: () => setAttempt((n) => n + 1) };
}

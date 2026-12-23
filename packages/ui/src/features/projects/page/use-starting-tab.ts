import { useEffect } from 'react';
import { useViewTabs } from '@/store/view-tabs';

interface Contents {
  /** Tasks and artifacts found so far. */
  found: number;
  loading: boolean;
  failed: boolean;
}

/** A project with nothing for its Overview opens on Chat. The first answer holds until the app restarts. */
export function useStartingTab(projectId: string, { found, loading, failed }: Contents) {
  const decided = useViewTabs((s) => projectId in s.tabs);
  const show = useViewTabs((s) => s.show);
  const starts = found || failed ? 'overview' : loading ? undefined : 'chat';
  useEffect(() => {
    if (!decided && starts) show(projectId, starts);
  }, [decided, projectId, show, starts]);
  return decided || !!starts;
}

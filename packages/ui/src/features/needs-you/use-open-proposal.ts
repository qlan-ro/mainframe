import { useProjectSettings } from '../projects/project-settings-store';
import type { HomeRef } from '../projects/placement/consult-links';
import { useOpenWorkerSession } from '../sessions/sidebar/use-open-worker-session';
import { usePageSplit } from '@/store/page-split';

/** A proposal is decided in the coordinator's chat, so nothing may cover it. */
export function useOpenProposal() {
  const open = useOpenWorkerSession();
  return (home: HomeRef) => {
    useProjectSettings.getState().close(home.projectId);
    usePageSplit.getState().close();
    open(home);
  };
}

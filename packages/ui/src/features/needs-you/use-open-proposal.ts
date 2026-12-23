import { useProjectSettings } from '../projects/project-settings-store';
import type { HomeRef } from '../projects/placement/consult-links';
import { useOpenWorkerSession } from '../sessions/sidebar/use-open-worker-session';
import { useViewTabs } from '@/store/view-tabs';

/** A proposal is decided in the coordinator's chat, so its page opens on that tab. */
export function useOpenProposal() {
  const open = useOpenWorkerSession();
  return (home: HomeRef) => {
    useProjectSettings.getState().close(home.projectId);
    useViewTabs.getState().show(home.projectId, 'chat');
    open(home);
  };
}

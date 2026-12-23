import type { CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { mfToast } from '@/lib/toast';
import { useSwitchToWorker } from '../daemon/use-switch-to-worker';
import { useOpenBot } from '../projects/bot-directory';
import { takeTurn } from '../sessions/navigation-turn';
import { useDaemonPort } from '../sessions/runtime/daemon-port-context';
import type { Account } from './account';
import { openSharedHome } from './shared-home';

/** Opens a shared project's home on this person's worker, creating it the first time. */
export function useVisitSharedProject() {
  const port = useDaemonPort();
  const switchToWorker = useSwitchToWorker();
  const home = useOpenBot();
  return async (account: Account, project: CloudProject, issueId?: string) => {
    const isCurrent = takeTurn();
    try {
      const id = await openSharedHome(account, project, { port, switchToWorker, isCurrent }, issueId);
      if (id && isCurrent()) await home(id);
    } catch (error) {
      if (!account.signal.aborted && isCurrent())
        mfToast.error(`Couldn’t open ${project.name}`, {
          description: error instanceof Error ? error.message : undefined,
        });
    }
  };
}

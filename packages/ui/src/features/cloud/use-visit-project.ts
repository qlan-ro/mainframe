import type { CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { mfToast } from '@/lib/toast';
import { useOpenBot } from '../projects/bot-directory';
import { useDaemonPort } from '../sessions/runtime/daemon-port-context';
import type { Account } from './account';
import { openSharedHome } from './workspace';

/** Opens a shared project's page, creating its private side on this worker the first time. */
export function useVisitProject() {
  const port = useDaemonPort();
  const openPage = useOpenBot();
  return async (account: Account, project: CloudProject, issueId?: string) => {
    try {
      const id = await openSharedHome(account, project, port, issueId);
      if (id) await openPage(id);
    } catch (error) {
      if (!account.signal.aborted)
        mfToast.error('Couldn’t open shared project', {
          description: error instanceof Error ? error.message : undefined,
        });
    }
  };
}

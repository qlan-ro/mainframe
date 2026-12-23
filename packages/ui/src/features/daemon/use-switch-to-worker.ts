import { useCallback } from 'react';
import { isWorkspace } from '@/lib/daemon/workspace';
import { WorkerUnavailable } from '../projects/placement/worker-client';
import { reopenWorkspace } from '../project-workers/reopen-workspace';
import { useDaemonSwitch } from './active-daemon-context';
import { daemonTarget } from './use-daemon-registry';

/** Makes a paired worker, or a project worker opened before, the active one, unless the person has picked something else by the time it is reachable. */
export function useSwitchToWorker() {
  const switchTo = useDaemonSwitch();
  return useCallback(
    async (workerId: string, isCurrent?: () => boolean) => {
      if (switchTo && isWorkspace(workerId)) return reopenWorkspace(workerId, switchTo, isCurrent);
      const target = await daemonTarget(workerId);
      if (!switchTo || !target) throw new WorkerUnavailable('That worker is no longer paired with this Mac.');
      if (isCurrent?.() !== false) await switchTo(target);
    },
    [switchTo],
  );
}

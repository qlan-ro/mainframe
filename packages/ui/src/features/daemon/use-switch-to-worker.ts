import { useCallback } from 'react';
import { WorkerUnavailable } from '../projects/placement/worker-client';
import { useDaemonSwitch } from './active-daemon-context';
import type { SwitchOptions } from './switch-options';
import { daemonTarget } from './use-daemon-registry';

/** Makes a paired worker the active one, unless the person has picked something else by the time it is reachable. */
export function useSwitchToWorker() {
  const switchTo = useDaemonSwitch();
  return useCallback(
    async (workerId: string, isCurrent?: () => boolean, options?: SwitchOptions) => {
      const target = await daemonTarget(workerId);
      if (!switchTo || !target) throw new WorkerUnavailable('That worker is no longer paired with this Mac.');
      if (isCurrent?.() !== false) await switchTo(target, options);
    },
    [switchTo],
  );
}

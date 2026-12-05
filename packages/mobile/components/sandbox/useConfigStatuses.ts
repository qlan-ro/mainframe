import { useMemo } from 'react';
import { useSandboxStore } from '../../store/sandbox';

export interface ConfigStatus {
  name: string;
  status: string;
}

/**
 * Per-config process statuses for the sandbox header's segmented switcher.
 *
 * Subscribes to the stable `processStatuses` map ref and derives the array with
 * `useMemo`. Returning freshly-built objects straight from a `useShallow` selector
 * defeats its one-level compare, so `getSnapshot` returns a new reference on every
 * render and React re-subscribes forever ("Maximum update depth exceeded").
 */
export function useConfigStatuses(projectId: string | undefined, configNames: string[]): ConfigStatus[] {
  const processStatuses = useSandboxStore((s) => s.processStatuses);
  return useMemo(
    () =>
      configNames.map((name) => ({
        name,
        status: projectId ? (processStatuses.get(`${projectId}:${name}`) ?? 'stopped') : 'stopped',
      })),
    [projectId, configNames, processStatuses],
  );
}

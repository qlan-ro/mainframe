import { lazy, Suspense } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useSandboxStore } from '@/store/sandbox';
import { selectLogs } from './select-logs';

const LaunchTerminal = lazy(() => import('./LaunchTerminal'));

export interface LaunchRef {
  /** `buildLaunchScope(projectId, effectivePath)` */
  scopeKey: string;
  /** The launch configuration's name. */
  processName: string;
}

export const useLaunchOutput = ({ scopeKey, processName }: LaunchRef) =>
  useSandboxStore(useShallow((s) => selectLogs(s.logsOutput, scopeKey, processName)));

export function LaunchOutput(launch: LaunchRef) {
  const entries = useLaunchOutput(launch);
  return (
    <Suspense fallback={null}>
      <LaunchTerminal key={JSON.stringify([launch.scopeKey, launch.processName])} {...launch} entries={entries} />
    </Suspense>
  );
}

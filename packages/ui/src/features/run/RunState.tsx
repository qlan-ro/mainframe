import type { LaunchProcessStatus } from '@qlan-ro/mainframe-types';
import { runningFor, useSince } from '@/features/workspace-tab/how-long';
import { useSandboxStore } from '@/store/sandbox';

const WORDS: Partial<Record<LaunchProcessStatus, string>> = {
  starting: 'starting',
  stopped: 'stopped',
  failed: 'failed',
};

/** Whether a launch runs, and since when. Without a time for one that ran before the app looked. */
export function RunState({ scopeKey, name }: { scopeKey: string; name: string }) {
  const status = useSandboxStore((s) => s.processStatuses[scopeKey]?.[name]);
  const ran = useSince(useSandboxStore((s) => s.runningSince[scopeKey]?.[name]));
  if (!status) return null;
  return (
    <span data-testid="run-state" className={status === 'failed' ? 'shrink-0 text-fail' : 'shrink-0'}>
      {WORDS[status] ?? runningFor(ran)}
    </span>
  );
}

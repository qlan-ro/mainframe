import { useEffect, useState } from 'react';
import type { LaunchProcessStatus } from '@qlan-ro/mainframe-types';
import { useSandboxStore } from '@/store/sandbox';

const TICK_MS = 15_000;

export function runningFor(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return 'running';
  if (minutes < 60) return `running ${minutes} min`;
  return `running ${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

const WORDS: Partial<Record<LaunchProcessStatus, string>> = {
  starting: 'starting',
  stopped: 'stopped',
  failed: 'failed',
};

/** Whether a launch runs, and since when. Without a time for one that ran before the app looked. */
export function RunState({ scopeKey, name }: { scopeKey: string; name: string }) {
  const status = useSandboxStore((s) => s.processStatuses[scopeKey]?.[name]);
  const since = useSandboxStore((s) => s.runningSince[scopeKey]?.[name]);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (since === undefined) return;
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [since]);
  if (!status) return null;
  return (
    <span data-testid="run-state" className={status === 'failed' ? 'shrink-0 text-fail' : 'shrink-0'}>
      {WORDS[status] ?? runningFor(since === undefined ? 0 : now - since)}
    </span>
  );
}

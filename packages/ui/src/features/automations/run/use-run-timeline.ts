/** useRunTimeline — one run's records, fetched on open and again on every update the daemon sends for that run. */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AutomationTimelineEntry } from '../contract';
import { useAutomationsStore } from '../data/use-automations-store';

interface Loaded {
  runId: string;
  /** Null until the first answer. A later failure keeps the records already shown. */
  timeline: AutomationTimelineEntry[] | null;
  error: string | null;
}

export interface RunTimeline {
  timeline: AutomationTimelineEntry[] | null;
  error: string | null;
  reload: () => void;
}

export function useRunTimeline(runId: string): RunTimeline {
  const gateway = useAutomationsStore((s) => s.gateway);
  // Bumped per step transition, so it catches updates that leave the run's status alone.
  const revision = useAutomationsStore((s) => s.runRevisions[runId] ?? 0);
  const [loaded, setLoaded] = useState<Loaded>({ runId, timeline: null, error: null });
  const latestRequest = useRef(0);

  const load = useCallback(async () => {
    const request = ++latestRequest.current;
    const settle = (patch: (previous: Loaded | null) => Omit<Loaded, 'runId'>) => {
      if (request !== latestRequest.current) return;
      setLoaded((l) => ({ runId, ...patch(l.runId === runId ? l : null) }));
    };
    try {
      const timeline = await gateway.getRunTimeline(runId);
      settle(() => ({ timeline, error: null }));
    } catch (err) {
      const error = err instanceof Error ? err.message : '';
      settle((previous) => ({ timeline: previous?.timeline ?? null, error }));
    }
  }, [gateway, runId]);

  useEffect(() => {
    void load();
  }, [load, revision]);

  const reload = useCallback(() => {
    setLoaded((l) => ({ ...l, error: null }));
    void load();
  }, [load]);

  const current = loaded.runId === runId ? loaded : null;
  return { timeline: current?.timeline ?? null, error: current?.error ?? null, reload };
}

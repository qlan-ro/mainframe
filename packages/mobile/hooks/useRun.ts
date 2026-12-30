import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ActionCatalogEntry,
  AutomationRunSummary,
  AutomationSummary,
  AutomationTimelineEntry,
} from '@qlan-ro/mainframe-types';
import { ApiRequestError, getAutomation, getAutomationRun, listAutomationActions } from '../lib/api';

export interface LoadedRun {
  run: AutomationRunSummary;
  timeline: AutomationTimelineEntry[];
  automation: AutomationSummary;
  catalog: ActionCatalogEntry[];
}

const EVERY_MS = 3000;

export const isLive = ({ status }: AutomationRunSummary) => status === 'running' || status === 'waiting';

async function load(runId: string): Promise<LoadedRun> {
  const { run, timeline } = await getAutomationRun(runId);
  // Without the catalog an action only loses its name.
  const [automation, catalog] = await Promise.all([
    getAutomation(run.automationId),
    listAutomationActions().catch(() => []),
  ]);
  return { run, timeline, automation, catalog };
}

/** Reads the run, again and again while it goes on. */
export function useRun(runId: string) {
  const [loaded, setLoaded] = useState<LoadedRun>();
  const [failure, setFailure] = useState<'gone' | 'offline'>();
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const turn = ++latest.current;
    try {
      const next = await load(runId);
      if (turn !== latest.current) return;
      setLoaded(next);
      setFailure(undefined);
    } catch (error) {
      if (turn !== latest.current) return;
      setFailure(error instanceof ApiRequestError && error.status === 404 ? 'gone' : 'offline');
    }
  }, [runId]);

  useEffect(() => {
    void reload();
    return () => {
      latest.current++;
    };
  }, [reload]);

  const live = !!loaded && isLive(loaded.run);
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => void reload(), EVERY_MS);
    return () => clearInterval(timer);
  }, [live, reload]);

  return { loaded, failure, reload };
}

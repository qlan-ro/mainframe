/** Results too long for the timeline, fetched one by one and kept while the run is on screen. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiRequestError } from '@/lib/api/http';
import type { AutomationStep, AutomationTimelineEntry } from '../contract';
import { useAutomationsStore } from '../data/use-automations-store';
import { cutLists } from './run-result';

export interface WholeResult {
  state: 'loading' | 'ready' | 'failed' | 'refused';
  output?: string;
  message?: string;
}

export interface WholeResults {
  byRef: Record<string, WholeResult>;
  load: (stepRef: string) => void;
}

const TOO_LARGE = 413;

function failure(error: unknown): WholeResult {
  const refused = error instanceof ApiRequestError && error.status === TOO_LARGE;
  return { state: refused ? 'refused' : 'failed', message: error instanceof Error ? error.message : undefined };
}

export function useWholeResults(runId: string, timeline: AutomationTimelineEntry[], steps: AutomationStep[]) {
  const gateway = useAutomationsStore((s) => s.gateway);
  const [byRef, setByRef] = useState<WholeResults['byRef']>({});
  const asked = useRef(new Set<string>());

  const load = useCallback(
    (stepRef: string) => {
      asked.current.add(stepRef);
      const put = (result: WholeResult) => setByRef((all) => ({ ...all, [stepRef]: result }));
      put({ state: 'loading' });
      gateway.getStepOutput(runId, stepRef).then(
        (output) => put({ state: 'ready', output }),
        (error: unknown) => put(failure(error)),
      );
    },
    [gateway, runId],
  );

  // A repeat names its passes by the items of its list, so that list is read without being asked for.
  const lists = JSON.stringify(cutLists(steps, timeline));
  useEffect(() => {
    for (const ref of JSON.parse(lists) as string[]) if (!asked.current.has(ref)) load(ref);
  }, [lists, load]);

  const whole: WholeResults = { byRef, load };
  const filled = timeline.map((entry) => {
    const output = byRef[entry.stepRef]?.output;
    return output == null ? entry : { ...entry, outputPreview: output };
  });
  return { whole, timeline: filled };
}

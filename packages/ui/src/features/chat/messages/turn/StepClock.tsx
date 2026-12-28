import { useLayoutEffect, useState } from 'react';
import type { ToolTiming } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { formatElapsedSeconds } from '../../format-duration';
import { formatStepDuration } from '../../format-step';
import { stepElapsedMs, stepElapsedTicks } from './step-timing';

export interface StepTiming {
  timing?: ToolTiming;
  running: boolean;
  reportedDurationMs?: number;
  minimumMs?: number;
}

/** A step's duration: ticking in whole seconds while it runs. */
export function useStepDuration({
  timing,
  running,
  reportedDurationMs,
  minimumMs = 0,
}: StepTiming): string | undefined {
  // The clock is state, not a render-time `Date.now()`: the React Compiler would
  // cache that read alongside `elapsed` and the timer would stop moving.
  const [now, setNow] = useState(() => Date.now());
  const ticking = stepElapsedTicks(timing, running, now);
  const startedAt = timing?.startedAt;
  // Read afresh for each start: a group's row goes on to its next step, which began after the last reading.
  useLayoutEffect(() => {
    if (!ticking) return;
    setNow(Date.now());
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [ticking, startedAt]);
  const elapsed = stepElapsedMs(timing, running, now, reportedDurationMs);
  if (elapsed === undefined || elapsed < minimumMs || (!running && elapsed < 100)) return undefined;
  return running ? formatElapsedSeconds(elapsed / 1000) : formatStepDuration(elapsed);
}

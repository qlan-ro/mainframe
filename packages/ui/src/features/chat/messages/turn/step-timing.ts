import type { ToolTiming } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';

const valid = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;

export function stepElapsedMs(timing: ToolTiming | undefined, running: boolean, now: number, reported?: number) {
  if (timing && valid(timing.startedAt) && timing.startedAt <= now) {
    if (timing.completedAt !== undefined) {
      if (valid(timing.completedAt) && timing.completedAt >= timing.startedAt && timing.completedAt <= now)
        return timing.completedAt - timing.startedAt;
    } else if (running) return now - timing.startedAt;
  }
  return !running && valid(reported) ? reported : undefined;
}

/**
 * Whether `stepElapsedMs` still moves with the clock: a live call, or a
 * completion the caller's clock has not reached yet.
 */
export function stepElapsedTicks(timing: ToolTiming | undefined, running: boolean, now: number): boolean {
  if (!timing || !valid(timing.startedAt)) return false;
  if (timing.completedAt === undefined) return running;
  return valid(timing.completedAt) && timing.completedAt > now;
}

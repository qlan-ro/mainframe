import { useState } from 'react';
import type { TranscriptMessage } from '../../view-model/transcript-message';

/** `steps` with `live` folded in: a step seen before takes its new copy in place, a new one goes last. */
export function foldStreamedSteps(
  steps: readonly TranscriptMessage[],
  live: readonly TranscriptMessage[],
  skipId: string,
): readonly TranscriptMessage[] {
  const at = new Map(steps.map(({ id }, index) => [id, index]));
  const next = [...steps];
  for (const message of live) {
    if (message.id === skipId) continue;
    const index = at.get(message.id);
    if (index === undefined) at.set(message.id, next.push(message) - 1);
    else next[index] = message;
  }
  return next;
}

/**
 * Every step a live-preview card's row has drawn while mounted (todo #467),
 * each at its latest copy, in arrival order. The row draws only its last steps,
 * so one that left them is still here. The card's own prompt (`promptId`) is
 * left out: the saved page brings it. `undefined` for any other card.
 */
export function useStreamedSteps(
  enabled: boolean,
  live: readonly TranscriptMessage[],
  promptId: string,
): readonly TranscriptMessage[] | undefined {
  const [seen, setSeen] = useState<{ live?: readonly TranscriptMessage[]; steps: readonly TranscriptMessage[] }>({
    steps: [],
  });
  if (!enabled) return undefined;
  if (seen.live === live) return seen.steps;
  const steps = foldStreamedSteps(seen.steps, live, promptId);
  setSeen({ live, steps });
  return steps;
}

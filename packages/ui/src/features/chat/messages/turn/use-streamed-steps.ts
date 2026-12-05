import { useState } from 'react';
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { savedCovers } from './merge-resumed-records';

/**
 * `steps` with `live` folded in: a step seen before takes its new copy in place;
 * a new one goes after the live step before it, or before the next live step
 * already held, or last.
 */
export function foldStreamedSteps(
  steps: readonly TranscriptMessage[],
  live: readonly TranscriptMessage[],
  skipId: string,
): readonly TranscriptMessage[] {
  const next = [...steps];
  const fresh = live.filter(({ id }) => id !== skipId);
  let anchor = -1;
  fresh.forEach((message, index) => {
    const at = next.findIndex(({ id }) => id === message.id);
    if (at >= 0) {
      next[at] = message;
      anchor = at;
      return;
    }
    if (anchor < 0) {
      const later = fresh.slice(index + 1).find((step) => next.some(({ id }) => id === step.id));
      anchor = later ? next.findIndex(({ id }) => id === later.id) : next.length;
    } else anchor += 1;
    next.splice(anchor, 0, message);
  });
  return next;
}

interface Seen {
  live?: readonly TranscriptMessage[];
  saved?: readonly TranscriptMessage[];
  /** The steps no loaded page holds as drawn: only these outlive the row's last steps. */
  kept: readonly TranscriptMessage[];
  steps: readonly TranscriptMessage[];
}

/**
 * The steps a live-preview card's row has drawn while mounted (todo #467), each
 * at its latest copy, in arrival order. The row draws only its last steps, so
 * one that left them stays here until a loaded page (`saved`) holds it as
 * drawn; then the history store owns it. The card's own prompt (`promptId`) is left
 * out: the saved page brings it. `undefined` for any other card.
 */
export function useStreamedSteps(
  enabled: boolean,
  live: readonly TranscriptMessage[],
  promptId: string,
  saved: readonly TranscriptMessage[] | undefined,
): readonly TranscriptMessage[] | undefined {
  const [seen, setSeen] = useState<Seen>({ kept: [], steps: [] });
  if (!enabled) return undefined;
  if (seen.live === live && seen.saved === saved) return seen.steps;
  const steps = seen.live === live ? seen.steps : foldStreamedSteps(seen.kept, live, promptId);
  const held = new Map(saved?.map((message) => [message.id, message]));
  const kept = held.size
    ? steps.filter((step) => !(held.has(step.id) && savedCovers(held.get(step.id)!, step)))
    : steps;
  setSeen({ live, saved, kept, steps });
  return steps;
}

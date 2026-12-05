/**
 * What late results add to a message's slice (`TurnSlice`): the line a turn an end woke opens with, and the
 * "Completed" row under each step whose work ended after its turn (`LateResults.tsx`).
 */
import type { ReactNode } from 'react';
import { Marker, MarkerContent } from '@/components/ui/marker';
import type { Step } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/group-steps';
import type { MessageSlice, TurnModel } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { cn } from '@/lib/utils';
import { CompletedRow, FinishedOpener } from './LateResults';
import { TRACE_GUIDE } from './RowDisclosure';

/**
 * The calls of the steps a slice draws whose work ended after their turn, as one string, so a row re-renders only when
 * it moves. A run of calls the slice draws can take in later messages' calls (`groupTurnSteps`), so the lookup goes by
 * the drawn steps, not the slice's own work. Reads only the ends that name this slice's turn.
 */
export function endedIn(model: TurnModel, turnKey: string, steps: readonly Step[]): string {
  if (!model.completions.size) return '';
  const calls: string[] = [];
  for (const step of steps)
    for (const { part } of step.type === 'single' ? [step.unit] : step.units)
      if (part.type === 'tool-call' && model.completions.get(part.toolCallId)?.turnKey === turnKey)
        calls.push(part.toolCallId);
  return calls.join(' ');
}

/** What woke the agent for this turn: the work that ended, by name, or the hidden prompt's own words. */
export function openerOf(slice: MessageSlice): ReactNode {
  if (slice.opens) return <FinishedOpener key="hidden-prompt" ends={slice.opens} fallback={slice.hiddenPromptEvent} />;
  if (!slice.hiddenPromptEvent) return undefined;
  return (
    <Marker key="hidden-prompt" variant="separator" className="mf-tr-divider">
      <MarkerContent>{slice.hiddenPromptEvent}</MarkerContent>
    </Marker>
  );
}

/** Work the step started that ended after the turn: its row stays with the step that started it. */
export function completedRows(step: Step, ended: string, turnKey: string): ReactNode[] {
  if (!ended) return [];
  const calls = new Set(ended.split(' '));
  return (step.type === 'single' ? [step.unit] : step.units).flatMap(({ part }) =>
    part.type === 'tool-call' && calls.has(part.toolCallId)
      ? [
          <div
            key={`completed:${part.toolCallId}`}
            data-work-turn={turnKey}
            className={cn('min-w-0 py-0.5', TRACE_GUIDE)}
          >
            <CompletedRow call={part.toolCallId} />
          </div>,
        ]
      : [],
  );
}

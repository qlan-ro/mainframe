/**
 * What late results add to a message's slice (`TurnSlice`): the line a turn an end woke opens with, and the
 * "Completed" row under each step whose work ended after its turn (`LateResults.tsx`).
 */
import type { ReactNode } from 'react';
import { Marker, MarkerContent } from '@/components/ui/marker';
import type { Step } from '../../view-model/turn/group-steps';
import type { MessageSlice, TurnModel } from '../../view-model/turn/types';
import { CompletedRow, FinishedOpener } from './LateResults';

/**
 * The calls of a slice's work whose work ended after their turn, as one string, so a row re-renders only when it
 * moves. Reads only the ends that name this slice's turn.
 */
export function endedIn(model: TurnModel, slice: MessageSlice): string {
  if (!model.completions.size) return '';
  const calls: string[] = [];
  for (const [call, { turnKey }] of model.completions)
    if (
      turnKey === slice.turnKey &&
      slice.work.some(({ part }) => part.type === 'tool-call' && part.toolCallId === call)
    )
      calls.push(call);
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
          <div key={`completed:${part.toolCallId}`} data-work-turn={turnKey} className="min-w-0 pl-5.5">
            <CompletedRow call={part.toolCallId} />
          </div>,
        ]
      : [],
  );
}

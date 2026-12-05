/** A run of steps as rows, text between them as plain lines, consecutive calls folded into one row. */
import { memo, useMemo } from 'react';
import { isMarkerTool } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-kind';
import { groupSteps, type Step } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/group-steps';
import type { TurnUnit } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { EventMarker } from '../../tools/markers/EventMarker';
import { ImageRow, TextUnit, ThoughtRow } from './TextUnit';
import { ToolRow, type ToolRowProps } from './ToolRow';
import { GroupRow } from './GroupRow';
import { useTranscriptScope } from './transcript-scope';
import { useTurnSelector } from './turn-context';

type StepOptions = Pick<ToolRowProps, 'turnKey' | 'wrapFallback'>;

export const StepUnit = memo(function StepUnit({ unit, ...options }: StepOptions & { unit: TurnUnit }) {
  const { part } = unit;
  if (part.type === 'reasoning') return <ThoughtRow unit={unit} />;
  if (part.type === 'image') return <ImageRow unit={unit} />;
  if (part.type !== 'tool-call') return <TextUnit unit={unit} step />;
  if (isMarkerTool(part.toolName)) return <EventMarker unit={unit} part={part} />;
  return <ToolRow unit={unit} part={part} {...options} />;
});

/** The calls among `units` whose background command still runs. */
function useBackground(units: readonly TurnUnit[]): ReadonlySet<string> {
  const ids = useTurnSelector(
    ({ children }) =>
      children.background.size === 0
        ? ''
        : units
            .flatMap(({ part }) =>
              part.type === 'tool-call' && children.background.has(part.toolCallId) ? [part.toolCallId] : [],
            )
            .join(' '),
    '',
  );
  return useMemo(() => new Set(ids ? ids.split(' ') : []), [ids]);
}

/** The entries a list of steps draws, each keyed by its first unit so a row keeps its place as others join. */
export function useSteps(units: readonly TurnUnit[], open = false, keepExpanded = false) {
  const { pendingToolIds: pending } = useTranscriptScope();
  const background = useBackground(units);
  return useMemo(
    () => groupSteps(units, { pending, background, open, keepExpanded }),
    [units, pending, background, open, keepExpanded],
  );
}

export function StepEntry({ step, ...options }: StepOptions & { step: Step }) {
  return step.type === 'group' ? (
    <GroupRow step={step} turnKey={options.turnKey} />
  ) : (
    <StepUnit unit={step.unit} {...options} />
  );
}

/** A sub-agent's steps. While it works, a call in progress is part of its run. */
export function StepList({ units }: { units: readonly TurnUnit[] }) {
  const steps = useSteps(units, useTranscriptScope().live === true);
  return (
    <>
      {steps.map((step) => (
        <StepEntry key={step.key} step={step} />
      ))}
    </>
  );
}

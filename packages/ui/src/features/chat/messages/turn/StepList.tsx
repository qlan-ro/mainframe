/** A run of steps as rows, text between them as plain lines, consecutive calls folded into one row. */
import { memo, useMemo } from 'react';
import { FolderSearch, ListChecks } from 'lucide-react';
import { groupLabel } from '../../view-model/turn/turn-summary';
import { isMarkerTool } from '../../view-model/turn/tool-kind';
import { resolveToolStatus } from '../../view-model/turn/tool-status';
import { groupSteps, type GroupStep, type Step } from '../../view-model/turn/group-steps';
import type { ToolPart, TurnUnit } from '../../view-model/turn/types';
import { EventMarker } from '../../tools/markers/EventMarker';
import { RowDisclosure } from './RowDisclosure';
import { RowGlyph } from './RowGlyph';
import { ImageRow, TextUnit, ThoughtRow } from './TextUnit';
import { ToolRow } from './ToolRow';
import { KIND_ICONS } from './tool-icons';
import { useTranscriptScope } from './transcript-scope';
import { useTurnSelector } from './turn-context';

function GroupRow({ step, turnKey }: { step: GroupStep; turnKey?: string }) {
  const { pendingToolIds } = useTranscriptScope();
  const parts = step.units.map((unit) => unit.part as ToolPart);
  // A call in progress is in the run only while the work is (`groupSteps`), so its own status says the row goes on.
  const going = parts.some((part) => resolveToolStatus(part, pendingToolIds) === 'running');
  const { verb, target, kind } = groupLabel(parts, going);
  const icon = kind === 'explore' ? FolderSearch : kind ? KIND_ICONS[kind] : ListChecks;
  return (
    <RowDisclosure
      rowKey={`group:${step.key}`}
      testId={`chat-step-group-${parts[0]!.toolCallId}`}
      name={`${verb} ${target}`}
      statusWord={going ? 'Running' : 'Done'}
      icon={<RowGlyph icon={icon} status={going ? 'running' : 'success'} />}
      verb={verb}
      target={target}
      receipt={`${parts.length} steps`}
      steps
      anchor={{ 'data-activity-group': parts.map((part) => part.toolCallId).join(' ') }}
    >
      {step.units.map((unit) => (
        <ToolRow key={unit.key} unit={unit} part={unit.part as ToolPart} turnKey={turnKey} />
      ))}
    </RowDisclosure>
  );
}

export const StepUnit = memo(function StepUnit({ unit, turnKey }: { unit: TurnUnit; turnKey?: string }) {
  const { part } = unit;
  if (part.type === 'reasoning') return <ThoughtRow unit={unit} />;
  if (part.type === 'image') return <ImageRow unit={unit} />;
  if (part.type !== 'tool-call') return <TextUnit unit={unit} step />;
  if (isMarkerTool(part.toolName)) return <EventMarker unit={unit} part={part} />;
  return <ToolRow unit={unit} part={part} turnKey={turnKey} />;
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

export function StepEntry({ step, turnKey }: { step: Step; turnKey?: string }) {
  return step.type === 'group' ? (
    <GroupRow step={step} turnKey={turnKey} />
  ) : (
    <StepUnit unit={step.unit} turnKey={turnKey} />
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

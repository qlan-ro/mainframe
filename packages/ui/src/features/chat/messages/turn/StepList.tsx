/** A run of steps as rows, text between them as plain lines, consecutive calls folded into one row. */
import { memo, useMemo } from 'react';
import { FolderSearch, ListChecks } from 'lucide-react';
import { groupLabel, latestLabel } from '../../view-model/turn/turn-summary';
import { isMarkerTool } from '../../view-model/turn/tool-kind';
import { resolveToolStatus } from '../../view-model/turn/tool-status';
import { groupSteps, type GroupStep, type Step } from '../../view-model/turn/group-steps';
import type { ToolPart, TurnUnit } from '../../view-model/turn/types';
import { EventMarker } from '../../tools/markers/EventMarker';
import { RowDisclosure } from './RowDisclosure';
import { RowGlyph } from './RowGlyph';
import { ImageRow, TextUnit, ThoughtRow } from './TextUnit';
import { ToolRow, useRowTarget, useToolFacts } from './ToolRow';
import { KIND_ICONS } from './tool-icons';
import { useTranscriptScope } from './transcript-scope';
import { useTurnSelector } from './turn-context';
import { useRunFailedOpen } from './use-failed-open';

function GroupRow({ step, turnKey }: { step: GroupStep; turnKey?: string }) {
  const { pendingToolIds } = useTranscriptScope();
  const parts = step.units.map((unit) => unit.part as ToolPart);
  const latest = step.units[step.units.length - 1]!;
  const latestPart = latest.part as ToolPart;
  const facts = useToolFacts({ unit: latest, part: latestPart });
  const { target } = useRowTarget(latestPart, facts);
  const statuses = parts.map((part) => resolveToolStatus(part, pendingToolIds));
  // A call in progress is in the run only while the work is (`groupSteps`), so its own status says the row goes on.
  const going = statuses.includes('running');
  const failed = statuses.filter((status) => status === 'failed').length;
  const ids = parts.map((part) => part.toolCallId);
  const failedOpen = useRunFailedOpen(turnKey, step.units, `group:${step.key}`);
  // While the next call would still join it, the row says what its latest call does, where that reads well
  // (`latestLabel`); otherwise, and after that, what they all did.
  const current = step.live ? latestLabel(latestPart, { verb: facts.verb, target }) : undefined;
  const label = current ?? groupLabel(parts, going);
  const icon = label.kind === 'explore' ? FolderSearch : label.kind ? KIND_ICONS[label.kind] : ListChecks;
  return (
    <RowDisclosure
      rowKey={`group:${step.key}`}
      // A page of older messages can put an earlier call in front of the run: it was keyed by a later one then.
      earlierKeys={step.units.slice(1).map((unit) => `group:${unit.key}`)}
      testId={`chat-step-group-${parts[0]!.toolCallId}`}
      name={`${label.verb} ${label.target}`.trim()}
      statusWord={going ? 'Running' : 'Done'}
      icon={<RowGlyph icon={icon} status={going ? 'running' : 'success'} />}
      verb={label.verb}
      target={label.target}
      receipt={
        <>
          {parts.length} steps
          {failed > 0 && (
            <>
              {' · '}
              <span className="text-fail">{failed} failed</span>
            </>
          )}
        </>
      }
      defaultOpen={failedOpen}
      steps
      anchor={{ 'data-activity-group': ids.join(' ') }}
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

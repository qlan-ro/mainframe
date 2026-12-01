/**
 * A folded run of calls (`group-steps.ts`), as the Codex desktop app draws an activity group: one muted line on the
 * transcript column. Settled, it says what the calls did by category, with the first category's icon ("Read files,
 * ran commands"; `group-summary.ts`) and no count of steps. While one of its calls runs it is live: that call's icon
 * and its present-tense words with its target ("Running pnpm test"), sweeping; it settles back once the call ends,
 * and a new call joining it makes it live again. The whole row opens it; its chevron follows the label.
 */
import type { ReactNode } from 'react';
import { FolderSearch, ListChecks } from 'lucide-react';
import { groupSummary, RUNNING_VERBS } from '../../view-model/turn/group-summary';
import { toolKind } from '../../view-model/turn/tool-kind';
import { resolveToolStatus } from '../../view-model/turn/tool-status';
import { toolTarget } from '../../view-model/turn/tool-values';
import type { GroupStep } from '../../view-model/turn/group-steps';
import type { ToolPart, TurnUnit } from '../../view-model/turn/types';
import { RowDisclosure } from './RowDisclosure';
import { ToolRow, useRowTarget, useToolFacts } from './ToolRow';
import { KIND_ICONS, type RowIcon } from './tool-icons';
import { useTranscriptScope } from './transcript-scope';
import { useRunFailedOpen } from './use-failed-open';

const glyph = (Icon: RowIcon) => <Icon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />;

/** The words of the call that runs: its kind's present tense and its own target ("Reading src/app.ts"). */
function useLiveWords(unit: TurnUnit): { verb: string; target: string } {
  const part = unit.part as ToolPart;
  const facts = useToolFacts({ unit, part });
  const { target } = useRowTarget(part, { ...facts, target: toolTarget(part).target || facts.target });
  return { verb: RUNNING_VERBS[toolKind(part.toolName)] ?? facts.verb, target };
}

/** Consecutive calls of one MCP tool fold again inside the group, with their own count. */
function repeats(units: readonly TurnUnit[]): TurnUnit[][] {
  const out: TurnUnit[][] = [];
  const toolOf = (unit: TurnUnit) => (unit.part as ToolPart).toolName;
  for (const unit of units) {
    const last = out[out.length - 1];
    if (last && toolKind(toolOf(unit)) === 'mcp' && toolOf(last[0]!) === toolOf(unit)) last.push(unit);
    else out.push([unit]);
  }
  return out;
}

function RepeatedCalls({ units, turnKey }: { units: readonly TurnUnit[]; turnKey?: string }) {
  const first = units[0]!.part as ToolPart;
  return (
    <RowDisclosure
      rowKey={`repeat:${units[0]!.key}`}
      testId={`chat-step-repeat-${first.toolCallId}`}
      name={`Called ${first.toolName}, ${units.length} calls`}
      icon={glyph(KIND_ICONS.mcp)}
      verb={`Called ${toolTarget(first).target || first.toolName}`}
      receipt={`${units.length} calls`}
      steps
    >
      {units.map((unit) => (
        <ToolRow key={unit.key} unit={unit} part={unit.part as ToolPart} turnKey={turnKey} />
      ))}
    </RowDisclosure>
  );
}

function Steps({ units, turnKey }: { units: readonly TurnUnit[]; turnKey?: string }): ReactNode {
  return repeats(units).map((run) =>
    run.length > 1 ? (
      <RepeatedCalls key={`repeat:${run[0]!.key}`} units={run} turnKey={turnKey} />
    ) : (
      <ToolRow key={run[0]!.key} unit={run[0]!} part={run[0]!.part as ToolPart} turnKey={turnKey} />
    ),
  );
}

export function GroupRow({ step, turnKey }: { step: GroupStep; turnKey?: string }) {
  const { pendingToolIds } = useTranscriptScope();
  const parts = step.units.map((unit) => unit.part as ToolPart);
  const statuses = parts.map((part) => resolveToolStatus(part, pendingToolIds));
  // A call in progress is in the run only while the work is (`groupSteps`): the newest one that runs leads the row.
  const running = statuses.lastIndexOf('running');
  const live = useLiveWords(step.units[running < 0 ? step.units.length - 1 : running]!);
  const summary = groupSummary(parts);
  const failed = statuses.filter((status) => status === 'failed').length;
  const failedOpen = useRunFailedOpen(turnKey, step.units, `group:${step.key}`);
  const going = running >= 0;
  const leadKind = going ? toolKind(parts[running]!.toolName) : summary.kind;
  const icon = leadKind === 'explore' ? FolderSearch : leadKind ? KIND_ICONS[leadKind] : ListChecks;
  const label = going ? live.verb : summary.label;
  const failures = failed > 0 ? `${failed} failed` : '';
  return (
    <RowDisclosure
      rowKey={`group:${step.key}`}
      // A page of older messages can put an earlier call in front of the run: it was keyed by a later one then.
      earlierKeys={step.units.slice(1).map((unit) => `group:${unit.key}`)}
      testId={`chat-step-group-${parts[0]!.toolCallId}`}
      name={[label, going ? live.target : '', failures].filter(Boolean).join(' ')}
      statusWord={going ? 'Running' : 'Done'}
      icon={glyph(icon)}
      verb={label}
      target={going ? live.target : undefined}
      receipt={failures || undefined}
      tone={failed ? 'fail' : undefined}
      shimmer={going}
      inlineChevron
      defaultOpen={failedOpen}
      steps
      anchor={{ 'data-activity-group': parts.map((part) => part.toolCallId).join(' ') }}
    >
      <Steps units={step.units} turnKey={turnKey} />
    </RowDisclosure>
  );
}

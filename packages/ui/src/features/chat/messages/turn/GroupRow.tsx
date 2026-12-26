import type { ReactNode } from 'react';
import { ListChecks } from 'lucide-react';
import { groupSummary, RUNNING_VERBS } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/group-summary';
import { toolKind } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-kind';
import { resolveToolStatus } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-status';
import { toolTarget } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-values';
import type { GroupStep } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/group-steps';
import type { ToolPart, ToolStatus, TurnUnit } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { RowDisclosure } from './RowDisclosure';
import { useStepThinking } from './TurnProgress';
import { ToolRow, useRowTarget, useToolFacts, useToolRowPresentation } from './ToolRow';
import { KIND_ICONS, STATUS_WORDS, type RowIcon } from './tool-icons';
import { useTranscriptScope } from './transcript-scope';
import { useRunFailedOpen } from './use-failed-open';

const glyph = (Icon: RowIcon) => <Icon aria-hidden className="shrink-0" />;

/** The words of the call that runs: its kind's present tense and its own target ("Reading src/app.ts"). */
function useLiveWords(unit: TurnUnit): { verb: string; target: string } {
  const part = unit.part as ToolPart;
  const facts = useToolFacts({ unit, part });
  const { target } = useRowTarget(part, facts);
  if (facts.kind === 'shell') return { verb: facts.verb, target };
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

function outcomes(statuses: readonly ToolStatus[]): { failed: number; denied: number } {
  const count = (outcome: ToolStatus) => statuses.filter((status) => status === outcome).length;
  return { failed: count('failed'), denied: count('denied') };
}

function RepeatedCalls({ units, turnKey }: { units: readonly TurnUnit[]; turnKey?: string }) {
  const first = units[0]!.part as ToolPart;
  const rowKey = `repeat:${units[0]!.key}`;
  const failedOpen = useRunFailedOpen(turnKey, units, rowKey);
  const { pendingToolIds } = useTranscriptScope();
  const { failed, denied } = outcomes(units.map((unit) => resolveToolStatus(unit.part as ToolPart, pendingToolIds)));
  const calls = [`${units.length} calls`, liveCounts(failed, denied)].filter(Boolean).join(', ');
  return (
    <RowDisclosure
      rowKey={rowKey}
      testId={`chat-step-repeat-${first.toolCallId}`}
      name={`Called ${first.toolName}, ${calls}`}
      icon={glyph(KIND_ICONS.mcp)}
      verb={`Called ${toolTarget(first).target || first.toolName}`}
      receipt={calls}
      defaultOpen={failedOpen}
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

function liveCounts(failed: number, denied: number): string | undefined {
  return [failed && `${failed} failed`, denied && `${denied} denied`].filter(Boolean).join(', ') || undefined;
}

function liveReceipt(counts: string | undefined, clock: string | undefined): ReactNode {
  if (!clock) return counts;
  return (
    <>
      {counts && `${counts} · `}
      <span data-transcript-clock>{clock}</span>
    </>
  );
}

export function GroupRow({ step, turnKey }: { step: GroupStep; turnKey?: string }) {
  const rowKey = `group:${step.key}`;
  const { thinking, ...thinkingProps } = useStepThinking(rowKey);
  const { pendingToolIds } = useTranscriptScope();
  const parts = step.units.map((unit) => unit.part as ToolPart);
  const statuses = parts.map((part) => resolveToolStatus(part, pendingToolIds));
  // A call in progress is in the run only while the work is (`groupSteps`): the newest one that runs leads the row.
  const running = statuses.lastIndexOf('running');
  const lead = step.units[running < 0 ? step.units.length - 1 : running]!;
  const {
    facts,
    duration,
    presentation: settled,
  } = useToolRowPresentation({ unit: lead, part: lead.part as ToolPart });
  const live = useLiveWords(lead);
  const { failed, denied } = outcomes(statuses);
  const summary = groupSummary(parts, failed, denied);
  const failedOpen = useRunFailedOpen(turnKey, step.units, `group:${step.key}`);
  const going = running >= 0;
  const leadKind = going ? toolKind(parts[running]!.toolName) : summary.kind;
  const showSettled = thinkingProps.thinkingCandidate && !going && facts.status !== 'running';
  const counts = liveCounts(failed, denied);
  const label = going ? live.verb : summary.label;
  return (
    <RowDisclosure
      rowKey={rowKey}
      // A page of older messages can put an earlier call in front of the run: it was keyed by a later one then.
      earlierKeys={step.units.slice(1).map((unit) => `group:${unit.key}`)}
      testId={`chat-step-group-${parts[0]!.toolCallId}`}
      name={going ? `${label} ${live.target}`.trim() : label}
      // Spoken once where the live verb says it already ("Running pnpm test").
      statusWord={STATUS_WORDS[going ? 'running' : 'success']}
      status={going ? 'running' : undefined}
      icon={glyph(leadKind ? KIND_ICONS[leadKind] : ListChecks)}
      verb={
        !going && failed ? (
          <>
            {label.split(/(\d+ failed)/).map((chunk, i) =>
              i === 1 ? (
                <span key={chunk} data-group-failure>
                  {chunk}
                </span>
              ) : (
                chunk
              ),
            )}
          </>
        ) : (
          label
        )
      }
      target={going ? live.target : undefined}
      // The settled label counts its failures and denials; the live one keeps them beside it, before its step's clock.
      receipt={going ? liveReceipt(counts, duration) : undefined}
      {...(showSettled && { ...settled, receipt: counts ?? settled.receipt })}
      {...(thinking && { name: 'Thinking' })}
      defaultOpen={failedOpen}
      {...thinkingProps}
      anchor={{ 'data-activity-group': parts.map((part) => part.toolCallId).join(' ') }}
    >
      <Steps units={step.units} turnKey={turnKey} />
    </RowDisclosure>
  );
}

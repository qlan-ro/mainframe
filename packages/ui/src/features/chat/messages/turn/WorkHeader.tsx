/**
 * A finished turn's one record (T1, T1b, T1i), as the turn level of shadcn Trace's Whole Turn: "Worked for 2m 4s,
 * 1 command failed" and its chevron, in the fail tone when a step failed or the turn ended on an error. Waiting on the
 * viewer (warning) and stopped (muted) say more than a failure and take precedence; the count stays in the title. How it
 * ended is spoken before it. The trigger folds the turn; beside it, the
 * agents it started and a press that opens it on the failed step. Its steps sit under Trace's guide line in their own
 * messages (`TurnSlice`). A running turn has none: its steps show as they come and its progress indicator says it runs
 * (`TurnProgress`).
 */
import { useLayoutEffect } from 'react';
import { LocateFixed } from 'lucide-react';
import {
  TraceCollapsible,
  TraceCollapsibleTrigger,
  TraceLine,
  TraceTitle,
  type TraceStatus,
} from '@/components/ui/trace';
import { formatTurnDuration } from '../../format-step';
import { failureText } from '../../view-model/turn/failure-text';
import type { ToolKind } from '../../view-model/turn/tool-kind';
import type { PartState, Turn } from '../../view-model/turn/types';
import { NO_CHILDREN, childCounts, turnState, type LiveChildren } from './live-children';
import { RowAction } from './RowDisclosure';
import { useRevealStep } from './reveal-step';
import { useTurnActions, useTurnSelector } from './turn-context';
import { useRowAnchor } from './use-row-anchor';

export const workId = (turnKey: string) => `chat-work-${encodeURIComponent(turnKey)}`;

/** How it ended, spoken before the record: nothing where nothing says, or where the title says it already. */
const STATE_WORDS: Record<PartState, string> = {
  'needs-you': '',
  going: '',
  error: 'Ended on an error',
  stopped: 'Stopped',
  finished: 'Finished',
  neutral: '',
};

const STATE_TONES: Partial<Record<PartState, TraceStatus>> = {
  'needs-you': 'warn',
  error: 'error',
  stopped: 'stopped',
};

function title(turn: Turn, failure: string): string {
  const lead = turn.needsYou
    ? 'Waiting on you'
    : turn.durationMs === undefined
      ? 'Worked'
      : `Worked for ${formatTurnDuration(turn.durationMs)}`;
  return failure ? `${lead}, ${failure}` : lead;
}

/** The record's name: how it ended, unless the title says it or nothing does, then the agents it started. */
function recordName(state: PartState, shown: string, turn: Turn, live: LiveChildren): string {
  const word = STATE_WORDS[state];
  const counts = childCounts(turn.children, live);
  const needs = counts?.needsYou ? `${counts.needsYou} need${counts.needsYou === 1 ? 's' : ''} you` : '';
  return [word ? `${word}: ${shown}` : shown, counts?.who, needs].filter(Boolean).join(', ');
}

/** Failed steps and delegated tasks whose work failed, with what each was. */
function failures(turn: Turn, live: LiveChildren) {
  const tasks = turn.children.filter((child) => live.failed.has(child.toolCallId));
  const kinds = tasks.map((child): ToolKind =>
    child.kind === 'workflow' ? 'workflow' : child.taskId || child.taskChatId ? 'delegate' : 'subagent',
  );
  return {
    ids: [...turn.failed, ...tasks.map((child) => child.toolCallId)],
    text: failureText([...turn.failedKinds, ...kinds], turn.retried.length),
  };
}

const COUNT_CLASS =
  'mf-tr-meta relative h-6 shrink-0 rounded-md px-1.5 whitespace-nowrap text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:focus-line-inset';

function AgentsCount({ turn, live }: { turn: Turn; live: LiveChildren }) {
  const reveal = useRevealStep(turn.key);
  const counts = childCounts(turn.children, live);
  if (!counts) return null;
  const waiting = turn.children.filter((child) => live.byCall.get(child.toolCallId) === 'needs-you');
  const first = waiting[0] ?? turn.children[0]!;
  const needs = counts.needsYou ? `${counts.needsYou} need${counts.needsYou === 1 ? 's' : ''} you` : '';
  const target = waiting.length
    ? waiting.length === 1
      ? 'the one that needs you'
      : 'the ones that need you'
    : turn.children.length === 1
      ? 'it'
      : 'them';
  return (
    <button
      type="button"
      data-testid={`chat-work-agents-${encodeURIComponent(turn.key)}`}
      aria-label={`${[counts.who, needs].filter(Boolean).join(' · ')}: show ${target}`}
      onClick={() => reveal(first.toolCallId, { open: false })}
      className={COUNT_CLASS}
    >
      {counts.who}
      {needs && (
        <>
          {' · '}
          <span className="text-warning">{needs}</span>
        </>
      )}
    </button>
  );
}

/** Opens the turn on the step its record counts as failed (T1b). */
function FailedReveal({ turn, ids, text }: { turn: Turn; ids: readonly string[]; text: string }) {
  const reveal = useRevealStep(turn.key);
  if (!text) return null;
  const first = ids[0] ?? turn.retried[0]!;
  return (
    <span data-retried={ids.length === 0} className="contents">
      <RowAction
        hoverOnly
        label={`Show ${ids.length ? 'the failed step' : 'the step'}`}
        testId={`chat-work-failed-${encodeURIComponent(turn.key)}`}
        onClick={() => reveal(first, { open: true })}
      >
        <LocateFixed />
      </RowAction>
    </span>
  );
}

export function WorkHeader({ turn }: { turn: Turn }) {
  const { toggle, register } = useTurnActions();
  const open = useTurnSelector((state) => state.open(turn.key), true);
  const live = useTurnSelector((state) => state.children, NO_CHILDREN);
  const { rowRef, beforeToggle } = useRowAnchor(open);
  useLayoutEffect(() => register(turn.key, beforeToggle), [register, turn.key, beforeToggle]);
  const state = turnState(turn);
  const failed = failures(turn, live);
  // How the turn stands outranks a failure in it: waiting on the viewer, or stopped by them.
  const tone = STATE_TONES[state] ?? (failed.ids.length ? 'error' : undefined);
  const shown = title(turn, failed.text);
  return (
    <TraceCollapsible
      ref={rowRef}
      data-testid={`chat-work-header-${encodeURIComponent(turn.key)}`}
      data-work-state={state}
      open={open}
      onOpenChange={() => toggle(turn.key)}
      retain={false}
      className="group/row"
    >
      <div className="flex min-h-7 w-full min-w-0 items-center gap-1">
        <TraceCollapsibleTrigger
          data-testid={`chat-work-toggle-${encodeURIComponent(turn.key)}`}
          // The steps are in their own messages, not in a content of this collapsible.
          aria-controls={open ? workId(turn.key) : undefined}
          aria-label={recordName(state, shown, turn, live)}
        >
          <TraceLine status={tone} statusLabel="">
            <TraceTitle>{shown}</TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <AgentsCount turn={turn} live={live} />
        <FailedReveal turn={turn} ids={failed.ids} text={failed.text} />
      </div>
    </TraceCollapsible>
  );
}

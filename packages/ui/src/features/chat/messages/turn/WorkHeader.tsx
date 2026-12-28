import { useLayoutEffect } from 'react';
import {
  TraceCollapsible,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceLine,
  TraceTitle,
  type TraceStatus,
} from '@/components/ui/trace';
import { formatTurnDuration } from '../../format-step';
import { failureText } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/failure-text';
import type { ToolKind } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-kind';
import type { PartState, Turn } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { NO_CHILDREN, childCounts, turnState, type LiveChildren } from './live-children';
import { useRevealStep } from './reveal-step';
import { useTurnActions, useTurnSelector } from './turn-context';
import { useRowAnchor } from './use-row-anchor';

export const workId = (turnKey: string) => `chat-work-${encodeURIComponent(turnKey)}`;

/** How it ended, spoken before the record: nothing where nothing says, or where the title says it already. */
const STATE_WORDS: Record<PartState, string> = {
  'needs-you': '',
  going: '',
  error: 'Ended on an error',
  stopped: '',
  finished: 'Finished',
  neutral: '',
};

const STATE_TONES: Partial<Record<PartState, TraceStatus>> = {
  'needs-you': 'warn',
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
function failureSummary(turn: Turn, live: LiveChildren): string {
  const tasks = turn.children.filter((child) => live.failed.has(child.toolCallId));
  const kinds = tasks.map((child): ToolKind =>
    child.kind === 'workflow' ? 'workflow' : child.taskId || child.taskChatId ? 'delegate' : 'subagent',
  );
  return failureText([...turn.failedKinds, ...kinds], turn.retried.length);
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
      data-transcript-work-agents
      aria-label={`${[counts.who, needs].filter(Boolean).join(' · ')}: show ${target}`}
      onClick={() => reveal(first.toolCallId)}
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

export function WorkHeader({ turn, counts }: { turn: Turn; counts?: string }) {
  const { toggle, register } = useTurnActions();
  const open = useTurnSelector((state) => state.open(turn.key), true);
  const live = useTurnSelector((state) => state.children, NO_CHILDREN);
  const { rowRef, beforeToggle } = useRowAnchor(open);
  useLayoutEffect(() => register(turn.key, beforeToggle), [register, turn.key, beforeToggle]);
  const state = turnState(turn);
  const worked = title(turn, turn.needsYou || state === 'stopped' ? failureSummary(turn, live) : '');
  const shown = state === 'stopped' ? `Stopped: ${worked}` : worked;
  return (
    <TraceCollapsible
      ref={rowRef}
      data-testid={`chat-work-header-${encodeURIComponent(turn.key)}`}
      data-work-state={state}
      open={open}
      onOpenChange={() => toggle(turn.key)}
      retain={false}
    >
      <div data-transcript-work-line className="flex min-h-7 w-full min-w-0 items-center gap-1">
        <TraceCollapsibleTrigger
          data-testid={`chat-work-toggle-${encodeURIComponent(turn.key)}`}
          // The steps are in their own messages, not in a content of this collapsible.
          aria-controls={open ? workId(turn.key) : undefined}
          aria-label={[recordName(state, shown, turn, live), counts].filter(Boolean).join(', ')}
        >
          <TraceLine status={STATE_TONES[state]} statusLabel="">
            <TraceTitle>{shown}</TraceTitle>
            {counts && <TraceDescription>{counts}</TraceDescription>}
          </TraceLine>
        </TraceCollapsibleTrigger>
        <AgentsCount turn={turn} live={live} />
      </div>
    </TraceCollapsible>
  );
}

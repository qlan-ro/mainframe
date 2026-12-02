/**
 * The running turn's progress indicator, at its bottom: the sign that a turn runs when nothing else on screen shows
 * it. It shows from the moment a message is sent (the optimistic `run.started`), before anything comes back, and says what the
 * turn does now (`use-turn-progress.ts`): Thinking, at once after the send and after a quiet second between steps.
 * While anything on screen shows the turn works (its streaming text, a running row) it shows nothing and takes no
 * space, so it never repeats a step's words or leaves a blank band under the text. A request that waits on the
 * viewer reads "Waiting on you". Once the turn is over the indicator is gone and the turn's record says how it went.
 *
 * One element for the whole list (`PlainMessages` keeps it after the newest sent message), kept while hidden: a phase
 * change re-renders it alone and never rebuilds it.
 */
import { createContext, useContext, useState, type ReactNode } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { ShieldAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useChatExtrasSelector } from '../../runtime/chat-extras';
import { Spinner } from './RowGlyph';
import { useTurnSelector } from './turn-context';
import { useTurnProgress } from './use-turn-progress';
import { THINKING, statusAnchorId, type TurnPhase } from '../../thread/turn-phase';
import { useThreadMessagesSelector } from '../../view-model/message-data';
import { resolveToolStatus } from '../../view-model/turn/tool-status';
import type { ToolPart } from '../../view-model/turn/types';
import { useTailGroup } from './use-slice-steps';
import { useTranscriptScope } from './transcript-scope';

/** A turn runs: the agent works, stops, or waits on the viewer inside its turn. */
function useTurnLive(): boolean {
  const running = useAuiState((s) => s.thread.isRunning);
  const runState = useChatExtrasSelector((extras) => extras?.state.runState.type);
  const waiting = useTurnSelector(({ model }) => model.runningKey !== undefined, false);
  return running || waiting || runState === 'running' || runState === 'cancelling';
}

const TailPhase = createContext<TurnPhase | null>(null);
const ThinkingOwner = createContext<string | undefined>(undefined);

export function TurnProgressProvider({ children }: { children: ReactNode }) {
  const live = useTurnLive();
  const phase = useTurnProgress(live);
  const group = useTailGroup();
  const turn = useTurnSelector(({ model }) => model.runningKey, undefined);
  const anchor = useThreadMessagesSelector(statusAnchorId);
  const { pendingToolIds } = useTranscriptScope();
  const candidate = group && group.units[group.units.length - 1]?.messageId === anchor ? group : undefined;
  const source = candidate && live ? JSON.stringify([turn, candidate.key]) : undefined;
  const active = candidate?.units.some(({ part }) => resolveToolStatus(part as ToolPart, pendingToolIds) === 'running');
  const [previous, setPrevious] = useState<string>();
  const retained = active || previous === source ? source : undefined;
  if (previous !== retained) setPrevious(retained);
  const owner = retained && phase.kind === 'label' && phase.text === 'Thinking' ? candidate?.key : undefined;
  return (
    <TailPhase.Provider value={live && !owner ? phase : null}>
      <ThinkingOwner.Provider value={owner}>{children}</ThinkingOwner.Provider>
    </TailPhase.Provider>
  );
}

export function GroupProgress({ stepKey, children }: { stepKey: string; children: ReactNode }) {
  return useContext(ThinkingOwner) === stepKey ? <ProgressLine phase={THINKING} inline /> : children;
}

export function TurnProgress() {
  const phase = useContext(TailPhase);
  return phase ? <ProgressLine phase={phase} /> : null;
}

/**
 * The indicator's line for a phase; one element whatever the phase, of no height while hidden. It sits on the
 * assistant column's left edge with a row's glyph size, where the turn's text and rows start, and states no time.
 */
export function ProgressLine({
  phase,
  testId = 'chat-turn-progress',
  inline = false,
}: {
  phase: TurnPhase;
  testId?: string;
  inline?: boolean;
}) {
  if (phase.kind !== 'label' && phase.kind !== 'needs-you')
    return <div data-testid={testId} data-phase="hidden" aria-hidden className="h-0" />;
  const needsYou = phase.kind === 'needs-you';
  return (
    <div data-testid={testId} data-phase={phase.kind} className={inline ? undefined : 'pt-2'}>
      <div role="status" className="flex min-h-6.5 min-w-0 items-center gap-2 text-sm/[22px]">
        {needsYou ? <ShieldAlert aria-hidden className="size-3.5 shrink-0 text-warning" /> : <Spinner />}
        <span
          data-testid={`${testId}-text`}
          className={cn('min-w-0 truncate font-medium', needsYou ? 'text-warning' : 'text-(--mf-tr-ink)')}
        >
          {needsYou ? 'Waiting on you' : phase.text}
        </span>
      </div>
    </div>
  );
}

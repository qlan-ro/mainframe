import { createContext, useContext, useState, type ReactNode } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { ShieldAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useChatExtrasSelector } from '../../runtime/chat-extras';
import { TraceIcon, TraceLine, TraceTitle } from '@/components/ui/trace';
import { useTurnSelector } from './turn-context';
import { useTurnProgress } from './use-turn-progress';
import { THINKING, QUIET_MS, statusAnchorId, type TurnPhase } from '../../thread/turn-phase';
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
  const phase = useTurnProgress(live, {
    delay: retained ? 5000 : QUIET_MS,
    key: retained ?? anchor,
  });
  const owner = retained && phase.kind === 'label' && phase.identity === 'Thinking' ? candidate?.key : undefined;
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
      <TraceLine
        role="status"
        status={needsYou ? 'warn' : 'running'}
        statusLabel=""
        className="min-h-6.5 text-sm/[22px]"
      >
        {needsYou && (
          <TraceIcon>
            <ShieldAlert />
          </TraceIcon>
        )}
        <TraceTitle data-testid={`${testId}-text`} className={cn('font-medium', !needsYou && 'text-(--mf-tr-ink)')}>
          {needsYou ? 'Waiting on you' : phase.text}
        </TraceTitle>
      </TraceLine>
    </div>
  );
}

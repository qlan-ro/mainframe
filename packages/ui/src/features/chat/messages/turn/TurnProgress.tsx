import { createContext, useContext, type ReactNode } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { ShieldAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useChatExtrasSelector } from '../../runtime/chat-extras';
import { TraceIcon, TraceLine, TraceTitle } from '@/components/ui/trace';
import { useTurnSelector } from './turn-context';
import { useTurnProgress } from './use-turn-progress';
import { QUIET_MS, THINKING, visibleTailId, type TurnPhase } from '../../thread/turn-phase';
import { useThreadMessagesSelector } from '../../view-model/message-data';
import { useTailStep } from './use-slice-steps';

/** A turn runs: the agent works, stops, or waits on the viewer inside its turn. */
function useTurnLive(): boolean {
  const running = useAuiState((s) => s.thread.isRunning);
  const runState = useChatExtrasSelector((extras) => extras?.state.runState.type);
  const waiting = useTurnSelector(({ model }) => model.runningKey !== undefined, false);
  return running || waiting || runState === 'running' || runState === 'cancelling';
}

const TailPhase = createContext<TurnPhase | null>(null);
const TakeoverCandidate = createContext<string | undefined>(undefined);
const ThinkingOwner = createContext<string | undefined>(undefined);

export function TurnProgressProvider({ children }: { children: ReactNode }) {
  const live = useTurnLive();
  const step = useTailStep();
  const turn = useTurnSelector(({ model }) => model.runningKey, undefined);
  const anchor = useThreadMessagesSelector(visibleTailId);
  const last = step?.type === 'group' ? step.units[step.units.length - 1] : step?.unit;
  const candidate = last?.messageId === anchor ? step : undefined;
  const row = candidate && (candidate.type === 'group' ? `group:${candidate.key}` : candidate.key);
  const source = row && live ? JSON.stringify([turn, row]) : undefined;
  const phase = useTurnProgress(live, {
    delay: source ? 5000 : QUIET_MS,
    key: source ?? anchor,
  });
  const owner = source && phase.kind === 'label' && phase.identity === 'Thinking' ? row : undefined;
  return (
    <TailPhase.Provider value={live && !owner ? phase : null}>
      <TakeoverCandidate.Provider value={source ? row : undefined}>
        <ThinkingOwner.Provider value={owner}>{children}</ThinkingOwner.Provider>
      </TakeoverCandidate.Provider>
    </TailPhase.Provider>
  );
}

export function useStepThinking(stepKey: string) {
  const thinkingCandidate = useContext(TakeoverCandidate) === stepKey;
  const thinking = useContext(ThinkingOwner) === stepKey;
  return {
    thinking,
    thinkingCandidate,
    announcement: thinking ? 'Thinking' : '',
    statusLine: thinking ? <ProgressLine phase={THINKING} inline /> : undefined,
  };
}

export function TurnProgress() {
  const phase = useContext(TailPhase);
  return phase ? <ProgressLine phase={phase} className="py-0.5" /> : null;
}

/**
 * The indicator's line for a phase; one element whatever the phase, of no height while hidden. It sits on the
 * assistant column's left edge with a row's glyph size, where the turn's text and rows start, and states no time.
 */
export function ProgressLine({
  phase,
  testId = 'chat-turn-progress',
  inline = false,
  className,
}: {
  phase: TurnPhase;
  testId?: string;
  inline?: boolean;
  className?: string;
}) {
  const Container = inline ? 'span' : 'div';
  if (phase.kind !== 'label' && phase.kind !== 'needs-you')
    return <Container data-testid={testId} data-phase="hidden" aria-hidden className="block h-0" />;
  const needsYou = phase.kind === 'needs-you';
  return (
    <Container data-testid={testId} data-phase={phase.kind} className={className}>
      <TraceLine
        role={inline ? undefined : 'status'}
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
    </Container>
  );
}

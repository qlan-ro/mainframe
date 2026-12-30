import { createContext, useContext, type ReactNode } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { useRunElapsed } from '../../thread/use-run-elapsed';
import { formatElapsedSeconds } from '../../format-duration';
import { useChatExtrasSelector } from '../../runtime/chat-extras';
import { BotWorking } from '../bot/BotWorking';
import { useAnswersOnly } from '../bot/bot-look';
import { TraceLine, TraceTitle } from '@/components/ui/trace';
import { useTurnSelector } from './turn-context';
import { useTurnProgress } from './use-turn-progress';
import { QUIET_MS, THINKING, visibleTailId, type TurnPhase } from '../../thread/turn-phase';
import { useThreadMessagesSelector } from '../../view-model/message-data';
import { useWorktreeSetup } from './use-worktree-setup';
import { WorktreeSetupRow } from './WorktreeSetupRow';
import { useTailStep } from './use-slice-steps';
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';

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
  const live = useTurnLive();
  const answersOnly = useAnswersOnly();
  const setup = useWorktreeSetup();
  if (setup) return <WorktreeSetupRow {...setup} />;
  if (answersOnly) return live ? <BotWorking phase={phase} /> : null;
  return phase ? <ProgressLine phase={phase} className="py-0.5" /> : null;
}

/** A wait with a label, by chat: when it began, kept while the chat is off screen. */
const waits = new Map<string, { key: string; startedAt: number }>();

function waitStart(chatId: string, key: string, known: number | undefined): number {
  const held = waits.get(chatId);
  if (held?.key === key) return held.startedAt;
  const startedAt = known ?? Date.now();
  waits.set(chatId, { key, startedAt });
  return startedAt;
}

/** The last thing on screen, as "message, parts, since when nothing followed": a step's end, or the run's own start. */
function lastDone(messages: readonly TranscriptMessage[]): string {
  const id = visibleTailId(messages);
  const message = messages.find((each) => each.id === id);
  const last = message?.content[message.content.length - 1];
  const since = message?.role === 'user' ? 'run' : last?.type === 'tool-call' && last.timing?.completedAt;
  return [id, message?.content.length, since || ''].join(' ');
}

function WaitClock({ identity }: { identity: string }) {
  const chatId = useChatExtrasSelector((extras) => extras?.state.chatId) ?? '';
  const run = useChatExtrasSelector((extras) => {
    const state = extras?.state.runState;
    return state && 'startedAtMs' in state ? state.startedAtMs : undefined;
  });
  const done = useThreadMessagesSelector(lastDone);
  const since = done.split(' ')[2];
  const known = since === 'run' ? run : Number(since) || undefined;
  const key = [identity, run, done].join(' ');
  const seconds = useRunElapsed(true, waitStart(chatId, key, identity === 'Thinking' ? known : undefined));
  if (!seconds || seconds < 30) return null;
  return (
    <span aria-hidden className="text-xs tabular-nums text-muted-foreground">
      {formatElapsedSeconds(seconds)}
    </span>
  );
}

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
  if (phase.kind === 'needs-you')
    return (
      <Container data-testid={testId} data-phase={phase.kind} role="status" className="sr-only">
        <span data-testid={`${testId}-text`}>Waiting on you</span>
      </Container>
    );
  if (phase.kind !== 'label')
    return <Container data-testid={testId} data-phase="hidden" aria-hidden className="block h-0" />;
  return (
    <Container data-testid={testId} data-phase={phase.kind} className={className}>
      <TraceLine
        role={inline ? undefined : 'status'}
        status="running"
        statusLabel=""
        className="min-h-6.5 text-sm/[22px]"
      >
        <TraceTitle data-testid={`${testId}-text`} className="font-medium text-(--mf-tr-ink)">
          {phase.text}
        </TraceTitle>
        {['Thinking', 'Compacting', 'Reconnecting'].includes(phase.identity) && <WaitClock identity={phase.identity} />}
      </TraceLine>
    </Container>
  );
}

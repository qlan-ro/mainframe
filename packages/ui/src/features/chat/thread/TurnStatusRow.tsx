/**
 * The turn status row: the legacy list's last line while a turn runs. It reports
 * the phase (`use-turn-progress.ts`, the same words as the plain list's progress
 * indicator), how long the turn has run, and live background work, and it
 * outlives the turn while background tasks run. Only the legacy list draws it
 * (`VirtualMessages.tsx`); the plain list draws `TurnProgress`.
 *
 * `chat-thread-running` exists only while the turn runs (e2e waits read its
 * removal as the turn's end).
 */
import { FadeLabel } from '@/components/ui/fade-label';
import { useContext, useEffect, useRef, useState } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { MainColumnContext } from '@/features/session-panel/main-column';
import { useRightColumn } from '@/store/right-column';
import { useHasSessionDetails } from '@/features/session-panel/use-has-session-details';
import { runningCount } from '@/features/session-panel/activity-view';
import { useTurnStalled } from '../runtime/use-turn-stalled';
import { useChatExtras } from '../runtime/chat-extras';
import { formatElapsedSeconds } from '../format-duration';
import { Spinner } from '../messages/turn/RowGlyph';
import { useRunElapsed } from './use-run-elapsed';
import { BotWorking } from '../messages/bot/BotWorking';
import { useAnswersOnly } from '../messages/bot/bot-look';
import { useTurnSelector } from '../messages/turn/turn-context';
import { useTurnProgress } from '../messages/turn/use-turn-progress';
import { isReconnectText, retryStatusTestId } from './retry-status';
import { runningTasksLabel } from './turn-phase';

const FINISHED_FLASH_MS = 1500;
/** Each segment and phase change fades in, rising 3px (the desktop apps' 180ms morph). */
const ENTER =
  'motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-[3px] duration-180 ease-[cubic-bezier(0.2,0,0,1)]';

/** The running turn's phase as this row's words; empty while its text streams (the text is the sign). */
function usePhase(): string {
  const phase = useTurnProgress(true);
  if (phase.kind === 'needs-you') return 'Waiting on you';
  return phase.kind === 'label' ? phase.text : '';
}

function useTurnClock() {
  const runState = useChatExtras()?.state.runState;
  const startedAtMs = runState && 'startedAtMs' in runState ? runState.startedAtMs : undefined;
  return useRunElapsed(true, startedAtMs);
}

function useRunningTasks() {
  return runningCount(Object.values(useChatExtras()?.state.backgroundTasks ?? {}));
}

function Separator() {
  return (
    <span aria-hidden className="text-muted-foreground/60">
      ·
    </span>
  );
}

function Elapsed({ seconds }: { seconds: number }) {
  return (
    <span className={cn('flex shrink-0 items-center gap-2', ENTER)}>
      <Separator />
      <span data-testid="chat-thread-running-elapsed" className="font-mono tabular-nums text-muted-foreground">
        {formatElapsedSeconds(seconds)}
      </span>
    </span>
  );
}

function RunningStatus() {
  const runningPhase = usePhase();
  const stalled = useTurnStalled();
  const phase = stalled ? 'No activity from Codex for 10 min' : runningPhase;
  const attention = stalled || phase === 'Waiting on you';
  // The shown text decides: the label (and its test id) outlives the retry by at most the phase dwell.
  const reconnecting = isReconnectText(phase);
  const chatId = useChatExtras()?.state.chatId ?? '';
  const elapsed = useTurnClock();
  return (
    <div data-testid="chat-thread-running" className="flex min-w-0 items-center gap-2">
      {attention || reconnecting ? (
        <span
          aria-hidden
          className="size-1.5 shrink-0 animate-pulse rounded-full bg-warning-dot motion-reduce:animate-none"
        />
      ) : (
        <Spinner />
      )}
      {/* Two spans: the enter morph and the idle pulse both own `animation`. */}
      <span
        key={reconnecting ? 'Reconnecting' : phase}
        data-testid={reconnecting ? retryStatusTestId(chatId) : undefined}
        className={cn('min-w-0', ENTER)}
      >
        <FadeLabel
          data-testid="chat-thread-running-text"
          className={cn('mf-phase-pulse font-medium', attention ? 'text-warning' : 'text-muted-foreground')}
        >
          {phase}
        </FadeLabel>
      </span>
      {elapsed !== undefined && <Elapsed seconds={elapsed} />}
    </div>
  );
}

/** "N tasks finished" for a moment after the last background task ends. */
function useFinishedFlash(count: number): number {
  const previous = useRef(count);
  const [finished, setFinished] = useState(0);
  useEffect(() => {
    const before = previous.current;
    previous.current = count;
    if (count > 0 || before === 0) return;
    setFinished(before);
    const timer = setTimeout(() => setFinished(0), FINISHED_FLASH_MS);
    return () => clearTimeout(timer);
  }, [count]);
  return count > 0 ? 0 : finished;
}

function BackgroundTasks({ count, finished }: { count: number; finished: number }) {
  const inColumn = useContext(MainColumnContext);
  const hasDetails = useHasSessionDetails(useChatExtras()?.state.chatId);
  const revealActivity = useRightColumn((s) => s.revealActivity);
  if (count > 0) {
    const label = runningTasksLabel(count);
    // Outside a panel column (side chats), and on Home and project pages, there is no Activity to reveal.
    if (!inColumn || !hasDetails)
      return (
        <span data-testid="chat-thread-running-tasks" className={cn('text-muted-foreground', ENTER)}>
          {label}
        </span>
      );
    return (
      <Button
        variant="ghost"
        size="xs"
        data-testid="chat-thread-running-tasks"
        aria-label={`${label}, show in Activity`}
        onClick={revealActivity}
        className={cn('-mx-2 text-muted-foreground', ENTER)}
      >
        {label}
      </Button>
    );
  }
  if (!finished) return null;
  return (
    <span data-testid="chat-thread-tasks-finished" className={cn('text-muted-foreground', ENTER)}>
      {finished} task{finished === 1 ? '' : 's'} finished
    </span>
  );
}

/** A thread whose turn waits on a request reports itself idle; the turn still runs, waiting on the viewer. */
function WaitingStatus() {
  return (
    <span data-testid="chat-thread-waiting" className="flex min-w-0 items-center gap-2">
      <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-warning-dot" />
      <span className="font-medium text-warning">Waiting on you</span>
    </span>
  );
}

export function TurnStatusRow() {
  const isRunning = useAuiState((s) => s.thread.isRunning);
  const waiting = useTurnSelector(
    ({ model }) => !isRunning && model.runningKey !== undefined && model.turns.get(model.runningKey)?.needsYou === true,
    false,
  );
  const count = useRunningTasks();
  const finished = useFinishedFlash(count);
  const answersOnly = useAnswersOnly();
  const phase = useTurnProgress(true);
  if (answersOnly) return isRunning || waiting ? <BotWorking phase={phase} /> : null;
  if (!isRunning && !waiting && !count && !finished) return null;
  return (
    <div
      data-transcript-turn-status
      data-testid="chat-turn-status"
      role="status"
      className="flex h-7 min-w-0 items-center gap-2 px-1 text-sm"
    >
      {isRunning && <RunningStatus />}
      {waiting && <WaitingStatus />}
      {(isRunning || waiting) && (count > 0 || finished > 0) && <Separator />}
      <BackgroundTasks count={count} finished={finished} />
    </div>
  );
}

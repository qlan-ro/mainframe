/**
 * The turn status row: the transcript's last line while a turn runs, as in the
 * Claude and Codex desktop apps. It reports the phase, how long the turn has run,
 * and live background work, and it outlives the turn while background tasks run.
 * It never names a tool: the step's own row does. Only the legacy list draws it
 * (`VirtualMessages.tsx`); the plain list has none (`PlainMessages.tsx` says why).
 *
 * `chat-thread-running` exists only while the turn runs (e2e waits read its
 * removal as the turn's end).
 */
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { useThreadMessagesSelector } from '../view-model/message-data';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { PanelColumnContext, usePanelControl } from '@/features/session-panel/panel-control-store';
import { runningCount } from '@/features/session-panel/activity-view';
import { useTurnStalled } from '../runtime/use-turn-stalled';
import { useChatExtras } from '../runtime/chat-extras';
import { formatElapsedSeconds } from '../format-duration';
import { Spinner } from '../messages/turn/RowGlyph';
import { useRunElapsed } from './use-run-elapsed';
import { isReconnectText, retryStatusTestId, useRetryLabel } from './retry-status';
import { runningTasksLabel, turnPhase } from './turn-phase';
import { useStableLabel } from './use-stable-label';

const FINISHED_FLASH_MS = 1500;
/** Each segment and phase change fades in, rising 3px (the desktop apps' 180ms morph). */
const ENTER =
  'motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-[3px] duration-180 ease-[cubic-bezier(0.2,0,0,1)]';

function usePhase() {
  const extras = useChatExtras();
  const permissions = extras?.permissions;
  const pending = useMemo(
    () =>
      new Set(
        Object.values(permissions ?? {}).flatMap((entry) => (entry.request.toolUseId ? [entry.request.toolUseId] : [])),
      ),
    [permissions],
  );
  const retryLabel = useRetryLabel();
  const inputs = {
    stopping: extras?.state.runState.type === 'cancelling',
    compacting: extras?.state.compacting === true,
    awaitingInput: Object.keys(permissions ?? {}).length > 0,
    reconnecting: retryLabel !== null,
  };
  const phase = useThreadMessagesSelector((messages) => turnPhase(inputs, messages, pending));
  // A phase shows for at least a second, so tool gaps don't flicker Working/Thinking. The reconnect
  // phase carries its numbers as text: a new count under the same identity replaces the label at once.
  return useStableLabel({ identity: phase, text: phase === 'Reconnecting' ? (retryLabel ?? phase) : phase });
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
  const attention = stalled || phase === 'Needs your input';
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
        className={cn('min-w-0 truncate', ENTER)}
      >
        <span
          data-testid="chat-thread-running-text"
          className={cn('mf-phase-pulse font-medium', attention ? 'text-warning' : 'text-muted-foreground')}
        >
          {phase}
        </span>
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
  const columnId = useContext(PanelColumnContext);
  const revealActivity = usePanelControl((s) => s.revealActivity);
  if (count > 0) {
    const label = runningTasksLabel(count);
    // Outside a panel column (side chats) there is no Activity to reveal.
    if (!columnId)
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
        onClick={() => revealActivity(columnId)}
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

export function TurnStatusRow() {
  const isRunning = useAuiState((s) => s.thread.isRunning);
  const count = useRunningTasks();
  const finished = useFinishedFlash(count);
  if (!isRunning && !count && !finished) return null;
  return (
    <div data-testid="chat-turn-status" role="status" className="flex h-7 min-w-0 items-center gap-2 px-1 text-sm">
      {isRunning && <RunningStatus />}
      {isRunning && (count > 0 || finished > 0) && <Separator />}
      <BackgroundTasks count={count} finished={finished} />
    </div>
  );
}

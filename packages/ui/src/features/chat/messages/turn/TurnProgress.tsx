/**
 * The running turn's progress indicator, at its bottom: the only sign on the plain list that a turn runs. It shows
 * from the moment a message is sent (the optimistic `run.started`), before anything comes back, and says what the
 * turn does now (`use-turn-progress.ts`). While the turn's text streams it shows nothing, but keeps its line, so the
 * text above it does not move each time the model goes from writing to a step and back. A request that waits on the
 * viewer reads "Waiting on you". Once the turn is over the indicator is gone and the turn's record says how it went.
 *
 * One element for the whole list (`PlainMessages` keeps it after the newest sent message): a phase change re-renders
 * it alone.
 */
import { useAuiState } from '@assistant-ui/react';
import { ShieldAlert } from 'lucide-react';
import { useChatExtrasSelector } from '../../runtime/chat-extras';
import { Spinner } from './RowGlyph';
import { useTurnSelector } from './turn-context';
import { useTurnProgress } from './use-turn-progress';

/** A turn runs: the agent works, stops, or waits on the viewer inside its turn. */
function useTurnLive(): boolean {
  const running = useAuiState((s) => s.thread.isRunning);
  const runState = useChatExtrasSelector((extras) => extras?.state.runState.type);
  const waiting = useTurnSelector(({ model }) => model.runningKey !== undefined, false);
  return running || waiting || runState === 'running' || runState === 'cancelling';
}

export function TurnProgress() {
  const live = useTurnLive();
  const phase = useTurnProgress(live);
  if (!live) return null;
  const hidden = phase.kind === 'hidden';
  return (
    <div data-testid="chat-turn-progress" data-phase={phase.kind} aria-hidden={hidden || undefined} className="pt-2">
      <div role="status" className="flex min-h-7 min-w-0 items-center gap-2 px-1 text-sm/[22px]">
        {phase.kind === 'needs-you' && (
          <>
            <span className="grid size-4 shrink-0 place-items-center">
              <ShieldAlert aria-hidden className="size-4 text-warning" />
            </span>
            <span data-testid="chat-turn-progress-text" className="shrink-0 font-medium text-warning">
              Waiting on you
            </span>
          </>
        )}
        {phase.kind === 'label' && (
          <>
            <span className="grid size-4 shrink-0 place-items-center">
              <Spinner className="size-[13px]" />
            </span>
            <span data-testid="chat-turn-progress-text" className="min-w-0 truncate font-medium text-(--mf-tr-ink)">
              {phase.text}
            </span>
          </>
        )}
      </div>
    </div>
  );
}

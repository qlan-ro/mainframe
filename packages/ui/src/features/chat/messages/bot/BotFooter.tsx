import { turnState } from '../turn/live-children';
import { useTurnActions, useTurnSelector } from '../turn/turn-context';
import { turnDisclosureStore } from '../turn/turn-disclosure-store';
import { formatTurnDuration } from '../../format-step';
import { MessageActionBar } from '../MessageActionBar';
import { MessageTime } from '../MessageFooter';
import { useTranscriptScroll } from '../../thread/transcript-scroll-context';
import { useBotLook, useStepsViews } from './bot-look';
import { botTurns } from './bot-turns';
import { goToSteps } from './steps-focus';

/** Opens the full session view on one turn. */
export function SeeSteps({ turnKey, className }: { turnKey: string; className?: string }) {
  const look = useBotLook();
  const leaveTail = useTranscriptScroll()?.leaveTail;
  const { model } = useTurnActions();
  const steps = useTurnSelector((state) => botTurns(state.model).get(turnKey)?.steps ?? 0, 0);
  const hasWork = useTurnSelector((state) => state.model.turns.get(turnKey)?.hasWork === true, false);
  if (!look || (!steps && !hasWork)) return null;
  const { chatId } = look;
  function open(button: HTMLElement) {
    const turns = model();
    const first = botTurns(turns).get(turnKey)?.first;
    const header = [...turns.slices.values()].find((slice) => slice.turnKey === turnKey && slice.header);
    turnDisclosureStore.set(turnKey, 'open');
    useStepsViews.getState().open(chatId, turnKey);
    void goToSteps(button, {
      chatId,
      messageId: first?.messageId ?? header?.messageId ?? '',
      toolCallId: first?.part.type === 'tool-call' ? first.part.toolCallId : undefined,
      leaveTail,
    });
  }
  return (
    <button
      type="button"
      data-testid={`bot-see-steps-${encodeURIComponent(turnKey)}`}
      className={`shrink-0 rounded-md px-1 text-meta text-accent-ink hover:underline focus-visible:focus-line ${className ?? ''}`}
      data-see-steps={turnKey}
      onClick={(event) => open(event.currentTarget)}
    >
      {steps ? `See ${steps} ${steps === 1 ? 'step' : 'steps'}` : 'See the steps'}
    </button>
  );
}

/** Time, duration and the way to the steps, under an answer that is pointed at. */
export function BotFooter({ turnKey }: { turnKey: string }) {
  const took = useTurnSelector(({ model }) => model.turns.get(turnKey)?.durationMs, undefined);
  return (
    <div
      data-testid="chat-message-footer"
      className="mf-tr-footer absolute top-full left-0 z-1 flex h-6 min-w-0 items-center gap-1"
    >
      <MessageTime />
      {took !== undefined && took > 0 && (
        <span className="shrink-0 mf-tr-clock text-(--mf-tr-muted) tabular-nums">{formatTurnDuration(took)}</span>
      )}
      <SeeSteps turnKey={turnKey} />
      <MessageActionBar />
    </div>
  );
}

const ENDS = { stopped: 'Stopped', error: 'Ended on an error' } as const;

/** How a turn ended, where the answers don't say it. */
export function TurnEnd({ turnKey }: { turnKey: string }) {
  const state = useTurnSelector(({ model }) => {
    const turn = model.turns.get(turnKey);
    return turn && turnState(turn);
  }, undefined);
  const answered = useTurnSelector(({ model }) => botTurns(model).get(turnKey)?.answered === true, true);
  const words =
    state === 'stopped' || state === 'error'
      ? ENDS[state]
      : answered || state === 'needs-you'
        ? ''
        : 'Done, without an answer';
  if (!words) return null;
  return (
    <p data-testid="bot-turn-end" className={`text-body ${state === 'error' ? 'text-fail' : 'text-muted-foreground'}`}>
      {words}
    </p>
  );
}

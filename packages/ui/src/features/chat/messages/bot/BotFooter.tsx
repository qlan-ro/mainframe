import { turnState } from '../turn/live-children';
import { useTurnActions, useTurnSelector } from '../turn/turn-context';
import { turnDisclosureStore } from '../turn/turn-disclosure-store';
import { showActivityRow } from '@/features/session-panel/activity-source';
import { formatTurnDuration } from '../../format-step';
import { MessageActionBar } from '../MessageActionBar';
import { MessageTime } from '../MessageFooter';
import { useBotLook, useStepsViews } from './bot-look';
import { botTurns } from './bot-turns';

/** Opens the full session view on one turn. */
export function SeeSteps({ turnKey, className }: { turnKey: string; className?: string }) {
  const look = useBotLook();
  const show = useStepsViews((s) => s.show);
  const { model } = useTurnActions();
  const steps = useTurnSelector((state) => botTurns(state.model).get(turnKey)?.steps ?? 0, 0);
  const hasWork = useTurnSelector((state) => state.model.turns.get(turnKey)?.hasWork === true, false);
  if (!look || (!steps && !hasWork)) return null;
  const { chatId } = look;
  function open() {
    const first = botTurns(model()).get(turnKey)?.first;
    turnDisclosureStore.set(turnKey, 'open');
    show(chatId, true);
    if (first?.part.type !== 'tool-call') return;
    const target = { messageId: first.messageId, toolCallId: first.part.toolCallId };
    requestAnimationFrame(() => void showActivityRow(chatId, target, { open: false, focus: true }));
  }
  return (
    <button
      type="button"
      data-testid={`bot-see-steps-${encodeURIComponent(turnKey)}`}
      className={`shrink-0 rounded-md px-1 text-meta text-accent-ink hover:underline focus-visible:focus-line ${className ?? ''}`}
      onClick={open}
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

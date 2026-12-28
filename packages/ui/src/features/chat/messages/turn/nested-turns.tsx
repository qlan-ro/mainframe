/**
 * A sub-agent's transcript, inline and in its tab (`AgentSteps`), with the chat's turn presentation: a running turn
 * has no record, its steps show as they come and one progress indicator at the bottom says what it does now; a
 * finished turn folds its steps into its "Worked for" record (`WorkHeader`), folded until the viewer opens it, as a
 * chat's are (Settings › Chat, finished work), unless it ends on a failure nothing retried: that one shows open.
 *
 * The record reads its own turn context, built from the agent's turn model; the steps keep reading the transcript the
 * card sits in, as they always did.
 */
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { useUiPrefs } from '@/store/ui-prefs';
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import type { TurnModel } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { turnPhase } from '../../thread/turn-phase';
import { runningRows, type LiveChildren } from './live-children';
import { ProgressLine } from './TurnProgress';
import { TurnProvider, type TurnContextValue } from './turn-context';
import { lastFailure } from './use-failed-open';
import { encodePhase, useHeldPhase } from './use-turn-progress';
import { WorkHeader } from './WorkHeader';

interface NestedTurns {
  readonly value: TurnContextValue;
  readonly counts?: string;
}

const Context = createContext<NestedTurns | null>(null);

/** The agent's turns and which of their records the viewer flipped from how finished work shows. */
function useNestedTurnValue(model: TurnModel, children: LiveChildren): TurnContextValue {
  const [flipped, setFlipped] = useState<ReadonlySet<string>>(() => new Set());
  const keepOpen = useUiPrefs((state) => state.finishedWork === 'open');
  return useMemo<TurnContextValue>(() => {
    // Open until the viewer flips it: by the finished-work setting, or because the turn ends on a failure nothing
    // retried, whose own row then opens on its error (`use-failed-open.ts`).
    const shownAtFirst = (key: string) => {
      const turn = model.turns.get(key);
      return keepOpen || (turn !== undefined && lastFailure(turn, children) !== undefined);
    };
    const flip = (key: string, flippedTo?: boolean) =>
      setFlipped((previous) => {
        if (flippedTo !== undefined && flippedTo === previous.has(key)) return previous;
        const next = new Set(previous);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
    return {
      model,
      children,
      open: (key) => key === model.runningKey || shownAtFirst(key) !== flipped.has(key),
      expandSteps: () => false,
      toggle: (key) => flip(key),
      reveal: (key) => flip(key, !shownAtFirst(key)),
      register: () => () => undefined,
    };
  }, [model, children, flipped, keepOpen]);
}

/** The agent's last finished turn that has a record: the one its counts stand beside. */
export function finishedTurn(model: TurnModel): string | undefined {
  return [...model.slices.values()].filter((slice) => slice.header && slice.turnKey !== model.runningKey).pop()
    ?.turnKey;
}

/** The agent's turn model (`buildTurns` over its messages, running while the agent goes on). */
export function NestedTurnsProvider({
  model,
  liveChildren,
  counts,
  children,
}: {
  counts?: string;
  model: TurnModel;
  liveChildren: LiveChildren;
  children: ReactNode;
}) {
  const value = useNestedTurnValue(model, liveChildren);
  const turns = useMemo(() => ({ value, counts }), [value, counts]);
  return <Context.Provider value={turns}>{children}</Context.Provider>;
}

/**
 * How one of the agent's messages draws under its turn: the record its finished turn opens with (on the turn's first
 * message), and whether its steps show (the turn runs, or the viewer opened its record).
 */
export function useNestedSlice(messageId: string): { record?: ReactNode; shown: boolean } {
  const turns = useContext(Context);
  if (!turns) return { shown: true };
  const { value, counts } = turns;
  const slice = value.model.slices.get(messageId);
  if (!slice) return { shown: true };
  const running = slice.turnKey === value.model.runningKey;
  const turn = value.model.turns.get(slice.turnKey);
  const record =
    slice.header && turn && !running ? (
      <TurnProvider value={value}>
        <WorkHeader turn={turn} counts={finishedTurn(value.model) === slice.turnKey ? counts : undefined} />
      </TurnProvider>
    ) : undefined;
  return { record, shown: value.open(slice.turnKey) };
}

/**
 * The agent's running turn's progress indicator, under its steps. A returned call whose work its row still shows going
 * (a live agent's card, a background command's clock: `liveChildren`) counts as shown, as on the chat's own indicator.
 */
export function NestedProgress({
  messages,
  model,
  liveChildren,
  pendingToolIds,
}: {
  messages: readonly TranscriptMessage[];
  model: TurnModel;
  liveChildren: LiveChildren;
  pendingToolIds: ReadonlySet<string>;
}) {
  const needsYou = model.runningKey !== undefined && model.turns.get(model.runningKey)?.needsYou === true;
  const rows = runningRows(liveChildren);
  const inputs = { stopping: false, compacting: false, awaitingInput: needsYou, reconnecting: null, runningRows: rows };
  const phase = useHeldPhase(encodePhase(turnPhase(inputs, messages, pendingToolIds)));
  return <ProgressLine phase={phase} testId="chat-agent-progress" />;
}

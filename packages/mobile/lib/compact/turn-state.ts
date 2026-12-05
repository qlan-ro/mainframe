import type { TurnDisclosure } from './turn-types';
import type { TurnChoice } from '../../store/disclosure';

export interface TurnStateInput {
  turns: ReadonlyMap<string, TurnDisclosure>;
  /** The user's explicit choice per turn, if any. */
  choices: Readonly<Record<string, TurnChoice>>;
  invalid: Readonly<Record<string, true>>;
  /** Whether any activity member of the turn is open (the reader is inside that work). */
  innerOpen: (turn: TurnDisclosure) => boolean;
  /** A background agent is running: a turn that is still open stays open instead of folding underneath it. */
  backgroundAgent: boolean;
}

/**
 * The turns that fold on their own. A turn folds when its provider says work is done and a final answer is
 * eligible, unless the turn is unsafe (cancelled, failed, invalid, interrupted), a subagent is still running,
 * or the reader has a step inside it open. An explicit choice always wins and is not touched here.
 * `previous` is the set from the last pass: with a background agent running, a turn already folded stays
 * folded but an open one is not folded.
 */
export function automaticallyFolded(previous: ReadonlySet<string>, input: TurnStateInput): ReadonlySet<string> {
  const next = new Set(previous);
  for (const [key, turn] of input.turns) {
    if (input.choices[key] !== undefined) continue;
    const fold =
      turn.available &&
      !turn.unsafe &&
      !turn.invalid &&
      !input.invalid[key] &&
      (!input.backgroundAgent || previous.has(key)) &&
      !turn.activeAgent &&
      !input.innerOpen(turn);
    if (fold) next.add(key);
    else next.delete(key);
  }
  for (const key of next) if (!input.turns.has(key)) next.delete(key);
  return next.size === previous.size && [...next].every((key) => previous.has(key)) ? previous : next;
}

/** Whether a turn's work shows: always when the turn cannot fold, otherwise the choice, otherwise not folded. */
export function turnIsOpen(
  key: string,
  turns: ReadonlyMap<string, TurnDisclosure>,
  choices: Readonly<Record<string, TurnChoice>>,
  invalid: Readonly<Record<string, true>>,
  folded: ReadonlySet<string>,
): boolean {
  const turn = turns.get(key);
  if (!turn?.available || turn.unsafe || turn.invalid || invalid[key]) return true;
  const choice = choices[key];
  return choice ? choice === 'open' : !folded.has(key);
}

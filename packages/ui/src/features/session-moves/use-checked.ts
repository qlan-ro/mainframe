import { useEffect, useReducer, useState } from 'react';
import { describeProblem, type Problem } from './review-rules';

interface Answer<T> {
  key: string;
  scope: string;
  round: number;
  value?: T;
  problem?: Problem;
  /** The last value of this scope. */
  last?: T;
}

/**
 * Checks what `key` stands for whenever it changes. The newest check wins, however late an earlier one answers,
 * and `value` is only ever the answer for `key`. `shown` keeps the last value of the same `scope` in view.
 */
export function useChecked<T>(key: string | undefined, scope: string, check: () => Promise<T>) {
  const [answer, setAnswer] = useState<Answer<T>>();
  const [round, again] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (key === undefined) return;
    let newest = true;
    const keep = (found: Pick<Answer<T>, 'value' | 'problem'>) =>
      newest &&
      setAnswer((before) => ({
        key,
        scope,
        round,
        last: found.value ?? (before?.scope === scope ? before.last : undefined),
        ...found,
      }));
    check().then(
      (value) => keep({ value }),
      (error: unknown) => keep({ problem: describeProblem(error) }),
    );
    return () => void (newest = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` names everything the check depends on
  }, [key, round]);
  const now = answer?.key === key && answer?.round === round ? answer : undefined;
  return {
    checking: key !== undefined && !now,
    value: now?.value,
    problem: now?.problem,
    shown: answer?.scope === scope ? answer.last : undefined,
    again,
  };
}

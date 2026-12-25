'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { TriggerEntry } from './types';

/** The highlighted entry of one token's list, by what it is: a re-list can move its row. */
interface Mark {
  scope: string;
  entry: TriggerEntry;
  byArrow: boolean;
}

export interface Highlight {
  index: number;
  /** An arrow key put the highlight there, as opposed to the pointer or the list opening. */
  byArrow: boolean;
  point(index: number): void;
  step(by: 1 | -1): void;
}

const typeOf = (entry: TriggerEntry) => ('type' in entry ? entry.type : 'category');
const isSame = (a: TriggerEntry, b: TriggerEntry) => a.id === b.id && typeOf(a) === typeOf(b);

/** `scope` names the open token and its query, or is null with none open. A new one starts at the first row. */
export function useHighlight(entries: readonly TriggerEntry[], scope: string | null): Highlight {
  const [mark, setMark] = useState<Mark | null>(null);
  const found = mark?.scope === scope ? entries.findIndex((entry) => isSame(entry, mark!.entry)) : -1;
  const index = Math.max(found, 0);

  const latest = useRef({ entries, scope, index });
  latest.current = { entries, scope, index };

  useEffect(() => {
    setMark((held) => {
      const current = held?.scope === scope ? held : null;
      if (current && (entries.length === 0 || entries.some((entry) => isSame(entry, current.entry)))) return current;
      const first = entries[0];
      return first && scope !== null ? { scope, entry: first, byArrow: false } : null;
    });
  }, [entries, scope]);

  const move = useCallback((to: number, byArrow: boolean) => {
    const current = latest.current;
    const entry = current.entries[to];
    if (!entry || current.scope === null) return;
    current.index = to;
    setMark({ scope: current.scope, entry, byArrow });
  }, []);
  const point = useCallback((to: number) => move(to, false), [move]);
  const step = useCallback(
    (by: 1 | -1) => {
      const { entries: rows, index: from } = latest.current;
      move((from + by + rows.length) % rows.length, true);
    },
    [move],
  );

  return { index, byArrow: found !== -1 && mark!.byArrow, point, step };
}

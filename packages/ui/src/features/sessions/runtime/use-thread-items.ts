/** Real list reloads can replace the array while reusing every item. */
import { useRef } from 'react';
import { useAuiState, type AssistantState } from '@assistant-ui/react';

export type ThreadItems = AssistantState['threads']['threadItems'];

function sameEntries(a: ThreadItems, b: ThreadItems): boolean {
  return a === b || (a.length === b.length && a.every((entry, index) => entry === b[index]));
}

export function useThreadItems(): ThreadItems {
  const held = useRef<ThreadItems | null>(null);
  return useAuiState((s) => {
    const next = s.threads.threadItems;
    const prev = held.current;
    if (prev != null && sameEntries(prev, next)) return prev;
    held.current = next;
    return next;
  });
}

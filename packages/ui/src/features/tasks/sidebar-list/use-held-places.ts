import { useState } from 'react';
import type { TodoStatus } from '@/lib/api/todos';

interface Row {
  id: string;
  status: TodoStatus;
}

/**
 * Where each task of the list stands. A click on a task can move it to another group, which would put the next task
 * under the pointer, so from a click until the pointer leaves, every task keeps the group and place it had.
 */
export function useHeldPlaces(rows: readonly Row[]) {
  const places = new Map(rows.map(({ id, status }, at) => [id, { at, group: status }]));
  const [held, setHeld] = useState<typeof places | null>(null);
  const placeOf = (id: string) => held?.get(id) ?? places.get(id);
  return {
    countOf: (group: TodoStatus) => rows.filter(({ id }) => placeOf(id)?.group === group).length,
    /** The tasks of `group`, in order. */
    inGroup: <T>(tasks: readonly T[], idOf: (task: T) => string, group: TodoStatus) =>
      tasks
        .filter((task) => placeOf(idOf(task))?.group === group)
        .sort((a, b) => (placeOf(idOf(a))?.at ?? 0) - (placeOf(idOf(b))?.at ?? 0)),
    hold: () => setHeld((now) => now ?? places),
    release: () => setHeld(null),
  };
}

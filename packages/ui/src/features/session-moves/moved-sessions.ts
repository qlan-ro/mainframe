/**
 * The sessions that moved to another worker, so a list can tell the original
 * from its copy. The chat list doesn't say, so this device remembers the ones
 * it moved or opened. Ids only.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

const KEPT = 500;
type Moved = { keys: readonly string[] };

export const useMovedSessions = create<Moved>()(persist((): Moved => ({ keys: [] }), { name: 'mf-moved-sessions' }));

/** Adds keys made by `movedKey`. */
export function keepMoved(keys: readonly string[]) {
  const known = useMovedSessions.getState().keys;
  const fresh = keys.filter((key) => !known.includes(key));
  if (fresh.length > 0) useMovedSessions.setState({ keys: [...known, ...fresh].slice(-KEPT) });
}

export const movedKey = (workerId: string, chatId: string) => JSON.stringify([workerId, chatId]);

export function useHasMoved(workerId: string, chatId: string): boolean {
  return useMovedSessions((s) => s.keys.includes(movedKey(workerId, chatId)));
}

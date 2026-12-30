/**
 * What a person deleted and can still take back. Lists hide it at once; its
 * worker keeps it until the ten seconds are over (delete-with-undo.ts).
 * Kept in localStorage, so a window that closes in between loses no deletion.
 */
import { useMemo } from 'react';
import { create } from 'zustand';

export type DeletedKind = 'task' | 'note' | 'tag' | 'side-chat' | 'draft';

export interface PendingDelete {
  id: string;
  kind: DeletedKind;
  /** The worker it is deleted on, whichever worker is active by then. `CLOUD` for a shared note. */
  worker: string;
  /** Its project, or the main chat of a side chat. */
  scope: string;
  key: string;
  title: string;
  verb: 'Deleted' | 'Removed' | 'Discarded';
  /** This person's seat in the shared project a note belongs to. */
  member?: string;
  due: number;
}

export const CLOUD = 'cloud';

export type Deleted = Pick<PendingDelete, 'kind' | 'worker' | 'key'>;

interface Deletes {
  items: PendingDelete[];
  /** Deleted for good, while a list read before that may still name it. */
  gone: ReadonlySet<string>;
}

export const STORAGE_KEY = 'mf:pending-deletes';
const nameOf = ({ kind, worker, key }: Deleted) => JSON.stringify([kind, worker, key]);

export function storedDeletes(): PendingDelete[] {
  try {
    const rows: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(rows) ? rows.filter((row) => typeof row?.id === 'string' && typeof row.due === 'number') : [];
  } catch {
    return useDeletes.getState().items;
  }
}

export const useDeletes = create<Deletes>(() => ({ items: [], gone: new Set() }));

export function storeDeletes(items: PendingDelete[], gone?: Deleted): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    /* expected: without storage a deletion lasts as long as this window */
  }
  useDeletes.setState((s) => ({ items, gone: gone ? new Set([...s.gone, nameOf(gone)]) : s.gone }));
}

/** The name is in use again, so it is no longer the deleted one. */
export function nameReturned(deleted: Deleted): void {
  useDeletes.setState((s) => ({ gone: new Set([...s.gone].filter((name) => name !== nameOf(deleted))) }));
}

const isPending = (s: Deletes, deleted: Deleted) => s.items.some((item) => nameOf(item) === nameOf(deleted));
export const isGone = (deleted: Deleted, s = useDeletes.getState()): boolean => s.gone.has(nameOf(deleted));
export const isDeleted = (deleted: Deleted, s = useDeletes.getState()): boolean =>
  isGone(deleted, s) || isPending(s, deleted);

/** Says of anything of one kind on a worker whether it is deleted. */
export function useIsDeleted(kind: DeletedKind): (worker: string, key: string) => boolean {
  const state = useDeletes();
  return useMemo(() => (worker, key) => isDeleted({ kind, worker, key }, state), [state, kind]);
}

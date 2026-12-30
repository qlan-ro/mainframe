/**
 * The rows of the last full list. The thread list takes a new, retitled, archived
 * or removed row only from `adapter.list()`, so a change to one chat lands here and
 * the next `list()` answers from these rows instead of asking for every session.
 */
import type { RemoteThreadListAdapter } from '@assistant-ui/react';

export type SessionRow = Awaited<ReturnType<RemoteThreadListAdapter['fetch']>>;

/** Null until a full list came in: there is nothing to answer from before that. */
let rows: Map<string, SessionRow> | null = null;
let serveNext = false;

export const sessionRows = {
  replace(list: readonly SessionRow[]): void {
    rows = new Map(list.map((row) => [row.remoteId, row]));
  },
  /** The rows as they are now. Later changes leave this copy alone. */
  all(): ReadonlyMap<string, SessionRow> {
    return new Map(rows);
  },
  put(changed: readonly SessionRow[]): void {
    if (!rows) return;
    const added = changed.filter((row) => !rows?.has(row.remoteId));
    for (const row of changed) if (rows.has(row.remoteId)) rows.set(row.remoteId, row);
    if (added.length > 0) rows = new Map([...added.map((row) => [row.remoteId, row] as const), ...rows]);
  },
  patch(id: string, change: Partial<SessionRow>): void {
    const row = rows?.get(id);
    if (row) rows?.set(id, { ...row, ...change });
  },
  drop(ids: readonly string[]): void {
    for (const id of ids) rows?.delete(id);
  },
  /** The next `list()` answers from these rows. */
  serve(): void {
    serveNext = true;
  },
  takeServed(): SessionRow[] | null {
    const served = serveNext && rows ? [...rows.values()] : null;
    serveNext = false;
    return served;
  },
  clear(): void {
    rows = null;
    serveNext = false;
  },
};

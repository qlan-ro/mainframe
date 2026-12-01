import { useState } from 'react';

export interface KeyedRow {
  id: string;
  user: boolean;
}

const NO_KEYS: ReadonlyMap<string, string> = new Map();
const isPending = (id: string) => id.startsWith('local:');

/**
 * The React keys of rows whose key is not their id. A message the user sent first shows as a pending bubble
 * (`local:<clientId>`, `controller/project-messages.ts`) and is then replaced by the confirmed message under another
 * id. Keyed by id, that is one row removed and another built in the same commit, and the scroll position comes back
 * short of the bottom by the bubble's height for a frame or two (the owner cannot explain a move up while the content
 * grew). So the confirmed message takes over the bubble's key and its row stays.
 *
 * The match is by place, not by content: pending bubbles that left pair, oldest first, with user messages that are
 * new at the tail (after every row that was already there). A wrong pair only reuses a row's elements for another
 * message; what the row shows comes from its index.
 */
export function carryRowKeys(
  before: readonly KeyedRow[],
  keys: ReadonlyMap<string, string>,
  rows: readonly KeyedRow[],
): ReadonlyMap<string, string> {
  const present = new Set(rows.map((row) => row.id));
  const known = new Set(before.map((row) => row.id));
  const left = before.filter((row) => isPending(row.id) && !present.has(row.id)).map((row) => row.id);
  let tail = rows.length;
  while (tail > 0 && (!known.has(rows[tail - 1]!.id) || isPending(rows[tail - 1]!.id))) tail--;
  const next = new Map<string, string>();
  rows.forEach((row, index) => {
    const kept = keys.get(row.id);
    const key =
      kept ?? (index >= tail && row.user && !known.has(row.id) && !isPending(row.id) ? left.shift() : undefined);
    // A bubble that comes back (a send that failed after all) takes its own key again.
    if (key !== undefined && !present.has(key)) next.set(row.id, key);
  });
  const same = next.size === keys.size && [...next].every(([id, key]) => keys.get(id) === key);
  return same ? keys : next;
}

/** The rows' keys that differ from their id, carried from one list of rows to the next (`carryRowKeys`). */
export function useRowKeys(rows: readonly KeyedRow[]): ReadonlyMap<string, string> {
  const [carried, setCarried] = useState({ rows, keys: NO_KEYS });
  if (carried.rows === rows) return carried.keys;
  const next = { rows, keys: carryRowKeys(carried.rows, carried.keys, rows) };
  setCarried(next);
  return next.keys;
}

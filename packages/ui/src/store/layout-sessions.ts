/**
 * store/layout-sessions.ts — per-session map operations for the layout store:
 * dropping a session's remembered workspace (kill-before-remove) and adopting
 * one entry onto a different key (the draft → real-chat handoff, todo #354), and
 * what the store knows of the worker and the end of a session.
 * Kept separate from layout.ts so the store's actions stay thin wiring.
 */
import type { SessionWorkspace } from './layout';
import { workerDatabase } from '@/lib/daemon/worker-database';
import { tabIdsInRun } from './run-pane';
import { killAndDisposeCachedTerminals } from './terminal-cleanup';
import { releaseUrlTunnels } from './url-tunnel-cleanup';

/** Remove `sessionId`'s entry, disposing its terminals/URL tabs; identity-stable when absent. */
export function dropSessionEntry(
  sessions: Map<string, SessionWorkspace>,
  sessionId: string,
): Map<string, SessionWorkspace> {
  const entry = sessions.get(sessionId);
  if (!entry) return sessions;
  killAndDisposeCachedTerminals(tabIdsInRun(entry.run, 'terminal'));
  releaseUrlTunnels(tabIdsInRun(entry.run, 'url'));
  const next = new Map(sessions);
  next.delete(sessionId);
  return next;
}

/**
 * Move `fromId`'s entry onto `toId` (overwriting any existing `toId` entry —
 * the source, what's on screen, wins) and drop `fromId`. A strict no-op when
 * `fromId` has no entry: `toId` is neither written nor clobbered, which also
 * makes a re-entrant call (source already adopted away) a no-op.
 */
export function adoptSessionEntry(
  sessions: Map<string, SessionWorkspace>,
  fromId: string,
  toId: string,
): Map<string, SessionWorkspace> {
  const entry = sessions.get(fromId);
  if (!entry) return sessions;
  const next = new Map(sessions);
  next.delete(fromId);
  next.set(toId, entry);
  return next;
}

type Sessions = Map<string, SessionWorkspace>;

function change(
  sessions: Sessions,
  ids: readonly string[],
  next: (ws: SessionWorkspace) => SessionWorkspace,
): Sessions {
  const changed = ids.flatMap((id) => {
    const before = sessions.get(id);
    const after = before && next(before);
    return after && after !== before ? [[id, after] as const] : [];
  });
  return changed.length > 0 ? new Map([...sessions, ...changed]) : sessions;
}

/** Marks what the active worker says has ended. A workspace of another worker's database stays as it is. */
export function endSessionEntries(sessions: Sessions, ids: readonly string[]): Sessions {
  const database = workerDatabase();
  return change(sessions, ids, (ws) =>
    ws.ended || (ws.worker && database && ws.worker !== database) ? ws : { ...ws, ended: true },
  );
}

/** Notes the worker of the workspaces saved before it was known. */
export function claimSessionEntries(sessions: Sessions, ids: readonly string[], database: string): Sessions {
  return change(sessions, ids, (ws) => (ws.worker ? ws : { ...ws, worker: database }));
}

/** The workspace of a session that is opened now, so it is on the active worker and has not ended. */
export function openedEntry(ws: SessionWorkspace): SessionWorkspace {
  const worker = workerDatabase() ?? ws.worker;
  if (!ws.ended && ws.worker === worker) return ws;
  return { layout: ws.layout, run: ws.run, ...(worker && { worker }) };
}

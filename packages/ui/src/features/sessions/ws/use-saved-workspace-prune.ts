/**
 * useSavedWorkspacePrune: a session archived or deleted while this client was away sent it no
 * `chat.ended`, so its saved workspace, diff text included, is still here. On every connect this asks
 * the worker about all the saved ones and lets go of those that ended.
 *
 * The list on screen is only its latest part, so it is not asked. The store holds the workspaces of
 * every worker, so a session the worker does not know is gone only when its workspace carries the id of
 * that worker's own database. Any request that fails, or that a connection change overtakes, leaves
 * everything as it was.
 */
import { useEffect } from 'react';
import { chatExists, listChats } from '@/lib/api/chats';
import { readWorkerId } from '@/lib/api/worker-id';
import { nameWorkerDatabase } from '@/lib/daemon/worker-database';
import { useLayoutStore } from '@/store/layout';
import { isDraftSessionId } from '@/store/layout-persist';
import { daemonWs } from '../../../lib/daemon/ws-client';

/** The ids travel in the URL, which has a length limit. */
const IDS_PER_REQUEST = 50;

async function readStatuses(port: number, ids: readonly string[]): Promise<Map<string, string>> {
  const statuses = new Map<string, string>();
  for (let from = 0; from < ids.length; from += IDS_PER_REQUEST) {
    const asked = ids.slice(from, from + IDS_PER_REQUEST);
    const chats = await listChats(port, { ids: asked, includeTemporary: true });
    for (const { id, status } of chats) if (asked.includes(id)) statuses.set(id, status);
  }
  return statuses;
}

/** Those a named read left out and the worker itself no longer has: the read also leaves out side chats. */
async function goneAmong(ids: readonly string[]): Promise<string[]> {
  const gone: string[] = [];
  for (const id of ids) if (!(await chatExists(id))) gone.push(id);
  return gone;
}

async function forgetEndedWorkspaces(port: number, overtaken: () => boolean): Promise<void> {
  nameWorkerDatabase(null);
  try {
    const database = await readWorkerId(port);
    if (overtaken()) return;
    nameWorkerDatabase(database);
    const saved = [...useLayoutStore.getState().sessions].filter(([id, ws]) => !isDraftSessionId(id) && !ws.ended);
    const statuses = await readStatuses(
      port,
      saved.map(([id]) => id),
    );
    if (overtaken()) return;
    const missing = saved.filter(([id, ws]) => ws.worker === database && !statuses.has(id)).map(([id]) => id);
    const gone = await goneAmong(missing);
    if (overtaken()) return;
    const known = [...statuses.keys()];
    const { endSessions, claimSessions } = useLayoutStore.getState();
    endSessions([...known.filter((id) => statuses.get(id) === 'archived'), ...gone]);
    claimSessions(known, database);
  } catch (error) {
    console.warn('[sessions] could not check which saved workspaces belong to ended sessions', error);
  }
}

export function useSavedWorkspacePrune(port: number): void {
  useEffect(() => {
    let run = 0;
    const check = () => {
      const mine = ++run;
      if (daemonWs.connected) void forgetEndedWorkspaces(port, () => mine !== run);
    };
    check();
    const unsubscribe = daemonWs.subscribeConnection(check);
    return () => {
      run += 1;
      unsubscribe();
    };
  }, [port]);
}

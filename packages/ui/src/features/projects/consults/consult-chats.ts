/**
 * The sessions bots answer in, each with the session that asked. An answer
 * lives in the asking session's transcript, as a delegated task's does, so its
 * own session has no row and no unread dot. A worker marks the ones asked from
 * its own sessions. It can't know a session of another worker, so this device
 * remembers those it sent or showed. Ids only.
 */
import { useCallback, useMemo } from 'react';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { guardedStorage } from '@/lib/guarded-storage';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { useShallow } from 'zustand/react/shallow';
import { useWorkerSessions } from '../../sessions/runtime/worker-sessions';
import { useArchiving } from '../../sessions/sidebar/undo-archive';
import {
  threadItemsToSessionItems,
  type SessionItem,
  type ThreadListEntry,
} from '../../sessions/view-model/chat-to-thread-custom';
import { sessionStatus } from '../../sessions/view-model/session-status';
import { listedThreadItemsToSessionItems, withoutTaskChats } from '../../sessions/view-model/task-chats';
import type { HomeRef } from '../placement/consult-links';
import type { ConsultRow } from './ConsultReceipt';

const KEPT = 500;
type Asking = Readonly<Record<string, HomeRef>>;

export const useConsultChats = create<{ asking: Asking }>()(
  persist(() => ({ asking: {} }), { name: 'mf-consult-chats', storage: guardedStorage() }),
);

const keyOf = (workerId: string, chatId: string) => JSON.stringify([workerId, chatId]);

type Asked = Pick<SessionItem['custom'], 'askedByChatId'>;

/** The session that asked, by the worker's own mark or else by what this device remembers. */
function askerOf(
  workerId: string,
  chatId: string,
  custom?: Asked,
  asking = useConsultChats.getState().asking,
): Pick<HomeRef, 'workerId' | 'chatId'> | undefined {
  return custom?.askedByChatId ? { workerId, chatId: custom.askedByChatId } : asking[keyOf(workerId, chatId)];
}

/** Remembers what `session` asked on other workers. A shared bot's answers are not in any of this person's sessions. */
export function rememberConsults(session: HomeRef, rows: readonly ConsultRow[]): void {
  const { asking } = useConsultChats.getState();
  const fresh = rows.flatMap(({ chatId, link, shared }) => {
    if (shared || !link || link.workerId === session.workerId) return [];
    const key = keyOf(link.workerId, chatId);
    return asking[key] ? [] : [key];
  });
  if (fresh.length === 0) return;
  const added = fresh.map((key) => [key, session]);
  useConsultChats.setState({
    asking: Object.fromEntries([...Object.entries(asking), ...added].slice(-KEPT)) as Asking,
  });
}

/**
 * The session to mark unread for something new in `chatId`: the one that asked, or none while that is on another worker.
 * An asker that is not among the worker's `items`, such as an archived one, leaves the mark to the chat's own row.
 */
export function attentionSession(
  workerId: string,
  chatId: string,
  items: readonly SessionItem[],
  custom?: Asked,
): string | undefined {
  const asked = askerOf(workerId, chatId, custom);
  if (!asked) return chatId;
  if (asked.workerId !== workerId) return undefined;
  return items.some(({ id, remoteId }) => (remoteId ?? id) === asked.chatId) ? asked.chatId : chatId;
}

/** The sessions of the other workers that asked something, and of no others. */
function useAskers(asking: Asking, workerId: string) {
  const named = useMemo(
    () => [...new Set(Object.values(asking).map((asked) => asked.workerId))].filter((id) => id !== workerId),
    [asking, workerId],
  );
  const items = useWorkerSessions(useShallow((s) => named.map((id) => s.workers[id]?.items)));
  return useMemo(() => new Map(named.map((id, i) => [id, items[i]])), [named, items]);
}

interface ListState {
  archiving: ReadonlySet<string>;
  asking: Asking;
  /** What another worker lists. */
  itemsOf: (workerId: string) => readonly SessionItem[] | undefined;
}

/** Drops the consults whose asking session is still there to open them from, except one that waits for the person. */
function dropUnlisted(
  { archiving, asking, itemsOf }: ListState,
  workerId: string,
  items: SessionItem[],
  loaded: readonly SessionItem[],
): SessionItem[] {
  if (archiving.size) items = items.filter((item) => !archiving.has(keyOf(workerId, item.remoteId ?? item.id)));
  const here = new Set(loaded.map(({ id, remoteId }) => remoteId ?? id));
  const kept = items.filter(({ id, remoteId, custom }) => {
    const asked = askerOf(workerId, remoteId ?? id, custom, asking);
    if (!asked || sessionStatus(custom) === 'needs-you') return true;
    if (asked.workerId === workerId) return !here.has(asked.chatId);
    return !itemsOf(asked.workerId)?.some((item) => item.id === asked.chatId);
  });
  return kept.length === items.length ? items : kept;
}

/** The sessions of the active worker that the sidebar lists now, for a caller outside a render. */
export function listedNow(loaded: readonly SessionItem[]): SessionItem[] {
  const { workers } = useWorkerSessions.getState();
  const state: ListState = {
    archiving: useArchiving.getState(),
    asking: useConsultChats.getState().asking,
    itemsOf: (id) => workers[id]?.items,
  };
  const live = withoutTaskChats(loaded).filter(({ status }) => status !== 'archived');
  return dropUnlisted(state, getActiveDaemon().id, live, loaded);
}

export function useWithoutConsults(workerId: string) {
  const archiving = useArchiving();
  const asking = useConsultChats((s) => s.asking);
  const askers = useAskers(asking, workerId);
  return useCallback(
    (items: SessionItem[], loaded: readonly SessionItem[] = items): SessionItem[] =>
      dropUnlisted({ archiving, asking, itemsOf: (id) => askers.get(id) }, workerId, items, loaded),
    [asking, askers, workerId, archiving],
  );
}

/** The active worker's sessions a list shows: no archived ones, no delegated tasks and no consults. */
export function useListedSessions(entries: readonly ThreadListEntry[]): SessionItem[] {
  const withoutConsults = useWithoutConsults(getActiveDaemon().id);
  return useMemo(
    () => withoutConsults(listedThreadItemsToSessionItems(entries), threadItemsToSessionItems(entries)),
    [entries, withoutConsults],
  );
}

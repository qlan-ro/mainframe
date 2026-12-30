import { useArchiving } from '../../sessions/sidebar/undo-archive';
/**
 * The sessions bots answer in, each with the session that asked. An answer
 * lives in the asking session's transcript, as a delegated task's does, so its
 * own session has no row and no unread dot. The worker doesn't mark these chats
 * itself, so this device remembers the ones it sent or showed. Ids only.
 */
import { useCallback, useMemo } from 'react';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { guardedStorage } from '@/lib/guarded-storage';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { useShallow } from 'zustand/react/shallow';
import { useUnreadStore } from '@/store/unread-store';
import { useWorkerSessions } from '../../sessions/runtime/worker-sessions';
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

/** Remembers what `session` asked. A shared bot's answers are not in any of this person's sessions. */
export function rememberConsults(session: HomeRef, rows: readonly ConsultRow[]): void {
  const { asking } = useConsultChats.getState();
  const fresh = rows.flatMap(({ chatId, link, shared }) => {
    const key = keyOf(link?.workerId ?? session.workerId, chatId);
    return shared || asking[key] ? [] : [{ key, chatId }];
  });
  if (fresh.length === 0) return;
  const added = fresh.map(({ key }) => [key, session]);
  useConsultChats.setState({
    asking: Object.fromEntries([...Object.entries(asking), ...added].slice(-KEPT)) as Asking,
  });
  for (const { chatId } of fresh) useUnreadStore.getState().clearUnread(chatId);
}

/** The session to mark unread for something new in `chatId`: the one that asked, or none while that is on another worker. */
export function attentionSession(workerId: string, chatId: string): string | undefined {
  const asked = useConsultChats.getState().asking[keyOf(workerId, chatId)];
  if (!asked) return chatId;
  return asked.workerId === workerId ? asked.chatId : undefined;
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
  if (Object.keys(asking).length === 0) return items;
  const here = new Set(loaded.map(({ id, remoteId }) => remoteId ?? id));
  return items.filter(({ id, remoteId, custom }) => {
    const asked = asking[keyOf(workerId, remoteId ?? id)];
    if (!asked || sessionStatus(custom) === 'needs-you') return true;
    if (asked.workerId === workerId) return !here.has(asked.chatId);
    return !itemsOf(asked.workerId)?.some((item) => item.id === asked.chatId);
  });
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

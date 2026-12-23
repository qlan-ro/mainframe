/**
 * The sessions bots answer in, each with the session that asked. An answer
 * lives in the asking session's transcript, as a delegated task's does, so its
 * own session has no row and no unread dot. The worker doesn't mark these chats
 * itself, so this device remembers the ones it sent or showed. Ids only.
 */
import { useCallback, useMemo } from 'react';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { useUnreadStore } from '@/store/unread-store';
import { useWorkerSessions } from '../../sessions/runtime/worker-sessions';
import {
  threadItemsToSessionItems,
  type SessionItem,
  type ThreadListEntry,
} from '../../sessions/view-model/chat-to-thread-custom';
import { sessionStatus } from '../../sessions/view-model/session-status';
import { listedThreadItemsToSessionItems } from '../../sessions/view-model/task-chats';
import type { HomeRef } from '../placement/consult-links';
import type { ConsultRow } from './ConsultReceipt';

const KEPT = 500;
type Asking = Readonly<Record<string, HomeRef>>;

export const useConsultChats = create<{ asking: Asking }>()(
  persist(() => ({ asking: {} }), { name: 'mf-consult-chats' }),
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

/** Drops the consults whose asking session is still there to open them from, except one that waits for the person. */
export function useWithoutConsults(workerId: string) {
  const asking = useConsultChats((s) => s.asking);
  const askers = useWorkerSessions((s) => s.workers);
  return useCallback(
    (items: readonly SessionItem[], loaded: readonly SessionItem[] = items): SessionItem[] => {
      const here = new Set(loaded.map(({ id, remoteId }) => remoteId ?? id));
      return items.filter(({ id, remoteId, custom }) => {
        const asked = asking[keyOf(workerId, remoteId ?? id)];
        if (!asked || sessionStatus(custom) === 'needs-you') return true;
        if (asked.workerId === workerId) return !here.has(asked.chatId);
        return !askers[asked.workerId]?.items.some((item) => item.id === asked.chatId);
      });
    },
    [asking, askers, workerId],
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

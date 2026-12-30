/** Keeps what the person has read the same on every device: the worker says what is new, this device what it showed. */
import { useEffect } from 'react';
import { useIsConnected } from '@/app/ConnectionStatusContext';
import { markChatRead } from '@/lib/api/chats';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { usePersonHere } from '@/lib/person-here';
import { useUnreadStore } from '@/store/unread-store';
import { attentionSession, useConsultChats } from '../projects/consults/consult-chats';
import { forgetMarks, isNew, markRead, useReadMarks } from './read-marks';
import type { SessionItem } from './view-model/chat-to-thread-custom';

/** The reads on their way to the worker. */
const sending = new Set<string>();

async function tellWorker(port: number, chatId: string, unreadAt: string): Promise<void> {
  const read = `${port} ${chatId} ${unreadAt}`;
  if (sending.has(read)) return;
  sending.add(read);
  try {
    await markChatRead(port, chatId, unreadAt);
  } catch (error) {
    console.warn('[sessions] could not mark a session read', { chatId, error });
  }
  sending.delete(read);
}

type Mark = [chatId: string, unreadAt: string | undefined, custom?: SessionItem['custom']];

/** Every chat with a mark of its own: a side chat has no row, so its parent carries it. */
function marksOf(items: readonly SessionItem[]): Mark[] {
  return items.flatMap(({ id, remoteId, custom }): Mark[] => [
    [remoteId ?? id, custom.unreadAt, custom],
    ...(custom.sideChatId ? [[custom.sideChatId, custom.sideChatUnreadAt] as Mark] : []),
  ]);
}

/** The sessions of a worker with something new. A consult's answer is in the session that asked. */
export function unreadSessions(
  marks: Parameters<typeof isNew>[0],
  worker: string,
  items: readonly SessionItem[],
): ReadonlySet<string> {
  const fresh = marksOf(items).filter(([id, unreadAt]) => isNew(marks, worker, id, unreadAt));
  return new Set(fresh.flatMap(([id, , custom]) => attentionSession(worker, id, items, custom) ?? []));
}

/** `viewed` are the chats on screen. They are read once somebody is at the window and the worker is there to hear it. */
export function useReadState(items: readonly SessionItem[], viewed: ReadonlySet<string>, port: number): void {
  const reads = useIsConnected();
  const here = usePersonHere();
  const marks = useReadMarks();
  const asking = useConsultChats((s) => s.asking);
  useEffect(() => {
    const worker = getActiveDaemon().id;
    const unread = new Set([...unreadSessions(marks, worker, items)].filter((id) => !viewed.has(id)));
    const read = new Map<string, string>();
    const known: string[] = [];
    for (const [id, unreadAt, custom] of marksOf(items)) {
      if (!unreadAt) {
        known.push(id);
        continue;
      }
      const session = attentionSession(worker, id, items, custom);
      const fresh = isNew(marks, worker, id, unreadAt);
      const seen = viewed.has(id) || (!!session && viewed.has(session));
      if (fresh && seen && here && reads) read.set(id, unreadAt);
      if (!fresh && reads) void tellWorker(port, id, unreadAt);
    }
    const shown = useUnreadStore.getState().unread;
    if (shown.size !== unread.size || [...unread].some((id) => !shown.has(id))) useUnreadStore.setState({ unread });
    markRead(worker, read);
    if (reads) forgetMarks(worker, known);
  }, [items, viewed, port, reads, here, marks, asking]);
}

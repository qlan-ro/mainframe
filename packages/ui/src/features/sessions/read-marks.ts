import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { guardedStorage } from '@/lib/guarded-storage';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import type { SessionItem } from './view-model/chat-to-thread-custom';

type Marks = Readonly<Record<string, string>>;
type Identity = Pick<SessionItem, 'id' | 'remoteId' | 'custom'>;
const key = (worker: string, chatId: string) => JSON.stringify([worker, chatId]);

/**
 * Up to when this device has read a chat, until its worker knows it too. The name
 * is from before the worker kept it: a device hands over the failures it had seen.
 */
export const useReadMarks = create<Marks>()(
  persist(() => ({}), {
    name: 'mf:seen-failures',
    storage: guardedStorage(),
  }),
);

/** Whether the worker calls a chat unread and this device has not read it since. */
export function isNew(marks: Marks, worker: string, chatId: string, unreadAt: string | undefined): boolean {
  return !!unreadAt && !((marks[key(worker, chatId)] ?? '') >= unreadAt);
}

export function unseenFailure(marks: Marks, { id, remoteId, custom }: Identity, worker = getActiveDaemon().id) {
  if (!custom.failedAt || custom.displayStatus !== 'idle') return false;
  return isNew(marks, worker, remoteId ?? id, custom.unreadAt);
}

export function markRead(worker: string, read: ReadonlyMap<string, string>): void {
  if (read.size) useReadMarks.setState(Object.fromEntries([...read].map(([id, at]) => [key(worker, id), at])));
}

/** Drops the marks a worker has taken over. */
export function forgetMarks(worker: string, chatIds: readonly string[]): void {
  const held = useReadMarks.getState();
  const gone = new Set(chatIds.map((id) => key(worker, id)).filter((id) => id in held));
  if (!gone.size) return;
  useReadMarks.setState(Object.fromEntries(Object.entries(held).filter(([id]) => !gone.has(id))), true);
}

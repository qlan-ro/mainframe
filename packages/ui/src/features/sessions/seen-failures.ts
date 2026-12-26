import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { guardedStorage } from '@/lib/guarded-storage';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import type { SessionItem } from './view-model/chat-to-thread-custom';

type Seen = Record<string, string>;
type Identity = Pick<SessionItem, 'id' | 'remoteId' | 'custom'>;
const key = (item: Identity, worker = getActiveDaemon().id) => JSON.stringify([worker, item.remoteId ?? item.id]);

export const useSeenFailures = create<Seen>()(
  persist(() => ({}), {
    name: 'mf:seen-failures',
    storage: guardedStorage(),
  }),
);

export function unseenFailure(seen: Seen, item: Identity, worker?: string) {
  const { failedAt } = item.custom;
  return !!failedAt && item.custom.displayStatus === 'idle' && seen[key(item, worker)] !== failedAt;
}

export function markFailuresSeen(items: readonly SessionItem[], viewed: ReadonlySet<string>) {
  const seen = useSeenFailures.getState();
  const updates: Seen = {};
  for (const item of items) {
    if (!item.custom.failedAt || (!viewed.has(item.id) && !viewed.has(item.remoteId ?? item.id))) continue;
    if (unseenFailure(seen, item)) updates[key(item)] = item.custom.failedAt;
  }
  if (Object.keys(updates).length) useSeenFailures.setState(updates);
}

import { getActiveDaemon, subscribeActiveDaemon } from '@/lib/daemon/active-daemon';
import { useSyncExternalStore } from 'react';
import { workerDatabase, subscribeWorkerDatabase } from '@/lib/daemon/worker-database';
import { isWorkspace } from '@/lib/daemon/workspace';
import { useCloudAccount } from '@/features/cloud/account';
import { draftGeneration } from '@/features/sessions/new-thread/draft-generation';
import type { OutboxRecord } from './record';

export const cloudId = () => useCloudAccount.getState().account?.profile.id;
export function scope(chat: string, port = 0, worker = getActiveDaemon().id, cloud = cloudId()) {
  const account = isWorkspace(worker) ? (cloud ?? '') : '';
  const active = getActiveDaemon();
  const database = worker === active.id ? (worker === 'embed' ? active.baseUrl : workerDatabase()) : undefined;
  return { worker, account, chat, port, cloud, database };
}
export type Scope = ReturnType<typeof scope>;

export function belongs(
  record: Pick<OutboxRecord, 'worker' | 'account' | 'database'>,
  place: Pick<Scope, 'worker' | 'account' | 'database'>,
) {
  return (
    record.worker === place.worker &&
    record.account === place.account &&
    (!record.database || !place.database || record.database === place.database)
  );
}

export function useOutboxPlace() {
  const active = useSyncExternalStore(subscribeActiveDaemon, getActiveDaemon);
  const worker = active.id;
  const account = useCloudAccount((s) => (isWorkspace(worker) ? (s.account?.profile.id ?? '') : ''));
  const database = useSyncExternalStore(subscribeWorkerDatabase, workerDatabase);
  return { worker, account, database: worker === 'embed' ? active.baseUrl : database };
}

export function isHere(record: OutboxRecord, chat?: string): boolean {
  return belongs(record, scope('')) && (chat === undefined || chat === record.chat);
}

export function watchOwner() {
  const place = scope('');
  const generation = draftGeneration('');
  return () => generation === draftGeneration('') && belongs(place, scope(''));
}

export function requireOwner(current: () => boolean) {
  if (!current()) throw new Error('The worker or account changed.');
}

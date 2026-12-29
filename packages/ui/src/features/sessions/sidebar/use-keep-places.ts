/** Keeps the sidebar's order, also while another view is in its place. */
import { useEffect, useRef } from 'react';
import { useOutbox } from '@/features/chat/outbox/outbox';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { isDraftSessionId } from '@/store/layout-persist';
import { placeFirst, placeNew } from '@/store/session-places';
import { useWorkerSessions } from '../runtime/worker-sessions';
import type { SessionItem } from '../view-model/chat-to-thread-custom';

export function useKeepPlaces(items: readonly SessionItem[]): void {
  const listed = useRef(items);
  useEffect(() => {
    listed.current = items;
    placeNew(getActiveDaemon().id, items);
  }, [items]);

  const workers = useWorkerSessions((s) => s.workers);
  useEffect(() => {
    for (const [id, entry] of Object.entries(workers)) placeNew(id, entry.items);
  }, [workers]);

  useEffect(
    () =>
      useOutbox.subscribe(({ records }, before) => {
        const states = new Map(before.records.map(({ id, state }) => [id, state]));
        for (const { id, worker, chat, state, inQueue } of records) {
          if (state !== 'sending' || inQueue || states.get(id) === 'sending' || isDraftSessionId(chat)) continue;
          const parent = listed.current.find(({ custom }) => custom.sideChatId === chat);
          placeFirst(worker, parent ? (parent.remoteId ?? parent.id) : chat);
        }
      }),
    [],
  );
}

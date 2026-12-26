import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import { dropUnsentOf } from '@/features/chat/composer/unsent/unsent-store';
import { workerApi } from '../../projects/placement/worker-client';
import { patchWorkerItem, useWorkerSessions } from '../runtime/worker-sessions';
import { chatToSessionItem, type SessionItem } from '../view-model/chat-to-thread-custom';
import { sameData } from '../view-model/same-data';
import { sessionStatus } from '../view-model/session-status';
import { refreshMountedChats } from '../ws/refresh-chats';
import { archiveAfterUndo } from './undo-archive';

export function archiveStopsWork({ custom }: SessionItem) {
  return !!custom.isRunning || sessionStatus(custom) !== 'idle';
}

function unchanged(original: SessionItem, current: SessionItem) {
  return (
    current.status === original.status && current.title === original.title && sameData(original.custom, current.custom)
  );
}

export async function archiveIdle(worker: string, item: SessionItem, undo?: () => void) {
  const id = item.remoteId ?? item.id;
  let changed = false;
  const unsubscribe = useWorkerSessions.subscribe(({ workers }) => {
    const current = workers[worker]?.items.find((row) => row.id === id);
    if (current && !unchanged(item, current)) changed = true;
  });
  try {
    await archiveAfterUndo(
      worker,
      id,
      item.title,
      async () => {
        const api = await workerApi(worker);
        const chat = await api.chat(id);
        if (changed || chat.id !== id || !unchanged(item, chatToSessionItem(chat))) {
          mfToast.warning('The session changed. It wasn’t archived.');
          return;
        }
        await api.sessions.archive(id, false, chat.updatedAt);
        patchWorkerItem(worker, id, () => null);
        if (getActiveDaemon().id === worker) {
          dropUnsentOf(id);
          await refreshMountedChats([id]);
        }
      },
      undo,
    );
  } catch (error) {
    mfToast.error('Could not archive the chat', { description: error instanceof Error ? error.message : undefined });
  } finally {
    unsubscribe();
  }
}

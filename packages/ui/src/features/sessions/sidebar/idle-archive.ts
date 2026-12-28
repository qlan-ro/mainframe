import { sessionUnchanged, sideChatAsSeen } from '@qlan-ro/mainframe-client-core/sessions/view-model/archive-decision';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import { workerApi } from '../../projects/placement/worker-client';
import { patchWorkerItem, useWorkerSessions } from '../runtime/worker-sessions';
import { chatToSessionItem, type SessionItem } from '../view-model/chat-to-thread-custom';
import { refreshMountedChats } from '../ws/refresh-chats';
import { archiveAfterUndo } from './undo-archive';

/** Shows the row as the worker has it, so the next click knows what an archive would stop. */
async function showRow(worker: string, id: string, item: SessionItem | null) {
  patchWorkerItem(worker, id, () => item);
  if (getActiveDaemon().id === worker) await refreshMountedChats([id]);
}

export async function archiveIdle(worker: string, item: SessionItem, undo?: () => void) {
  const id = item.remoteId ?? item.id;
  let changed = false;
  const unsubscribe = useWorkerSessions.subscribe(({ workers }) => {
    const current = workers[worker]?.items.find((row) => row.id === id);
    if (current && !sessionUnchanged(item, current)) changed = true;
  });
  try {
    await archiveAfterUndo(
      worker,
      id,
      item.title,
      async () => {
        const sideChat = sideChatAsSeen(item);
        const api = await workerApi(worker);
        const chat = await api.chat(id);
        const now = chatToSessionItem(chat);
        // Nothing may be awaited before the request. The worker checks what happens from here on.
        if (changed || chat.id !== id || !sessionUnchanged(item, now)) {
          mfToast.warning('The session changed. It wasn’t archived.');
          if (chat.id === id) await showRow(worker, id, now);
          return;
        }
        await api.sessions.archiveIdle(id, {
          expectedUpdatedAt: chat.updatedAt,
          sideChat,
          keepWorktree: chat.worktreePath ?? null,
        });
        await showRow(worker, id, null);
      },
      undo,
    );
  } catch (error) {
    mfToast.error('Couldn’t archive the session', { description: error instanceof Error ? error.message : undefined });
  } finally {
    unsubscribe();
  }
}

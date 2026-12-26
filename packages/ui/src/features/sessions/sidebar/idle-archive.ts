import type { IdleArchiveRequest } from '@qlan-ro/mainframe-types';
import { sessionUnchanged } from '@qlan-ro/mainframe-client-core/sessions/view-model/archive-decision';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import { workerApi } from '../../projects/placement/worker-client';
import { patchWorkerItem, useWorkerSessions } from '../runtime/worker-sessions';
import { chatToSessionItem, type SessionItem } from '../view-model/chat-to-thread-custom';
import { refreshMountedChats } from '../ws/refresh-chats';
import { archiveAfterUndo } from './undo-archive';

/** When the side chat was last used. The parent does not change with it, and an archive deletes it for good. */
async function sideChatStamp(worker: string, { custom }: SessionItem): Promise<IdleArchiveRequest['sideChat']> {
  if (!custom.sideChatId) return null;
  const { id, updatedAt } = await (await workerApi(worker)).chat(custom.sideChatId);
  return { id, updatedAt };
}

export async function archiveIdle(worker: string, item: SessionItem, undo?: () => void) {
  const id = item.remoteId ?? item.id;
  let changed = false;
  const unsubscribe = useWorkerSessions.subscribe(({ workers }) => {
    const current = workers[worker]?.items.find((row) => row.id === id);
    if (current && !sessionUnchanged(item, current)) changed = true;
  });
  const sideBefore = sideChatStamp(worker, item).catch(() => undefined);
  try {
    await archiveAfterUndo(
      worker,
      id,
      item.title,
      async () => {
        const api = await workerApi(worker);
        const chat = await api.chat(id);
        const sideChat = await sideBefore;
        if (sideChat === undefined) throw new Error('Check the worker connection and try again.');
        // Nothing may be awaited after this. The worker checks what happens from here on.
        if (changed || chat.id !== id || !sessionUnchanged(item, chatToSessionItem(chat))) {
          mfToast.warning('The session changed. It wasn’t archived.');
          return;
        }
        await api.sessions.archiveIdle(id, {
          expectedUpdatedAt: chat.updatedAt,
          sideChat,
          keepWorktree: chat.worktreePath ?? null,
        });
        patchWorkerItem(worker, id, () => null);
        if (getActiveDaemon().id === worker) await refreshMountedChats([id]);
      },
      undo,
    );
  } catch (error) {
    mfToast.error('Couldn’t archive the session', { description: error instanceof Error ? error.message : undefined });
  } finally {
    unsubscribe();
  }
}

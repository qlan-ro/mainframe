import { archiveAfterUndo } from './undo-archive';
import { sessionStatus } from '../view-model/session-status';
/** What a sidebar row changes about a session on another worker. Each goes to that worker, and the row follows its answer. */
import { worktreeRemovalNotice } from '@qlan-ro/mainframe-client-core/sessions/worktree-removal';
import { mfToast } from '@/lib/toast';
import { workerApi } from '../../projects/placement/worker-client';
import { requestWorktreeArchiveChoice } from '../runtime/archive-confirm-bridge';
import { patchWorkerItem, useWorkerSessions } from '../runtime/worker-sessions';
import type { SessionItem } from '../view-model/chat-to-thread-custom';

const leaving = new Set<string>();

async function attempt(failure: string, change: () => Promise<void>): Promise<void> {
  try {
    await change();
  } catch (error) {
    mfToast.error(failure, { description: error instanceof Error ? error.message : undefined });
  }
}

export function pinWorkerSession(workerId: string, { id }: SessionItem, pinned: boolean): Promise<void> {
  return attempt(pinned ? 'Couldn’t pin the chat' : 'Couldn’t unpin the chat', async () => {
    await (await workerApi(workerId)).sessions.pin(id, pinned);
    patchWorkerItem(workerId, id, (item) => ({ ...item, custom: { ...item.custom, pinned } }));
  });
}

export function renameWorkerSession(workerId: string, { id, custom }: SessionItem, name: string): Promise<void> {
  return attempt('Couldn’t rename the chat', async () => {
    const title = await (await workerApi(workerId)).sessions.rename(id, custom.adapterId, name);
    patchWorkerItem(workerId, id, (item) => ({ ...item, title }));
  });
}

export async function setWorkerSessionTags(workerId: string, chatId: string, names: string[]): Promise<void> {
  const tags = await (await workerApi(workerId)).sessions.setTags(chatId, names);
  patchWorkerItem(workerId, chatId, (item) => ({ ...item, custom: { ...item.custom, tags } }));
}

/** Whether the session is gone: the person can still cancel over its worktree. */
async function remove(workerId: string, { id, custom, title }: SessionItem): Promise<boolean> {
  if (custom.temporary) {
    await (await workerApi(workerId)).sessions.discard(id);
    return true;
  }
  const busy = sessionStatus(custom) !== 'idle' || !!custom.isRunning;
  const choice =
    custom.worktreePath || busy
      ? await requestWorktreeArchiveChoice(id, custom.worktreePath, workerId, title, busy)
      : { deleteWorktree: false };
  if (choice === 'cancel') return false;
  const { worktree } = await (await workerApi(workerId)).sessions.archive(id, choice.deleteWorktree);
  const notice = worktreeRemovalNotice(worktree);
  if (notice) mfToast.warning(notice.title, { description: notice.body });
  return true;
}

/** Archives it, or discards a temporary one. A second click while that runs does nothing. */
export async function archiveWorkerSession(workerId: string, item: SessionItem): Promise<void> {
  const key = `${workerId}:${item.id}`;
  if (leaving.has(key)) return;
  leaving.add(key);
  const failure = item.custom.temporary ? 'Could not discard the chat' : 'Could not archive the chat';
  await attempt(failure, async () => {
    const proceed = async () => {
      const current = useWorkerSessions.getState().workers[workerId]?.items.find((row) => row.id === item.id) ?? item;
      if (await remove(workerId, current)) patchWorkerItem(workerId, item.id, () => null);
    };
    if (
      item.custom.temporary ||
      item.custom.worktreePath ||
      item.custom.isRunning ||
      sessionStatus(item.custom) !== 'idle'
    )
      await proceed();
    else await archiveAfterUndo(workerId, item.id, item.title, proceed);
  });
  leaving.delete(key);
}

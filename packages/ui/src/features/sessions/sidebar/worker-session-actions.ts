import { archiveStopsWork } from '@qlan-ro/mainframe-client-core/sessions/view-model/archive-decision';
import { archiveIdle } from './idle-archive';
import { confirmDiscardSession } from './confirm-discard-session';
/** What a sidebar row changes about a session on another worker. Each goes to that worker, and the row follows its answer. */
import { worktreeRemovalNotice } from '@qlan-ro/mainframe-client-core/sessions/worktree-removal';
import { mfToast } from '@/lib/toast';
import { workerApi } from '../../projects/placement/worker-client';
import { requestWorktreeArchiveChoice } from '../runtime/archive-confirm-bridge';
import { patchWorkerItem } from '../runtime/worker-sessions';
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
  return attempt(pinned ? 'Couldn’t pin the session' : 'Couldn’t unpin the session', async () => {
    await (await workerApi(workerId)).sessions.pin(id, pinned);
    patchWorkerItem(workerId, id, (item) => ({ ...item, custom: { ...item.custom, pinned } }));
  });
}

export function renameWorkerSession(workerId: string, { id, custom }: SessionItem, name: string): Promise<void> {
  return attempt('Couldn’t rename the session', async () => {
    const title = await (await workerApi(workerId)).sessions.rename(id, custom.adapterId, name);
    patchWorkerItem(workerId, id, (item) => ({ ...item, title }));
  });
}

export async function setWorkerSessionTags(workerId: string, chatId: string, names: string[]): Promise<void> {
  const tags = await (await workerApi(workerId)).sessions.setTags(chatId, names);
  patchWorkerItem(workerId, chatId, (item) => ({ ...item, custom: { ...item.custom, tags } }));
}

/** Whether the session is gone: the person can still cancel the question. */
async function remove(workerId: string, item: SessionItem): Promise<boolean> {
  const { id, custom, title } = item;
  if (custom.temporary) {
    if (!(await confirmDiscardSession(item, workerId))) return false;
    await (await workerApi(workerId)).sessions.discard(id);
    return true;
  }
  const busy = archiveStopsWork(item);
  const choice = await requestWorktreeArchiveChoice(id, custom.worktreePath, workerId, title, busy);
  if (choice === 'cancel') return false;
  const { sessions } = await workerApi(workerId);
  const { worktree } = await sessions.archive(id, choice.deleteWorktree, choice.changedCopies);
  const notice = worktreeRemovalNotice(worktree);
  if (notice) mfToast.warning(notice.title, { description: notice.body });
  return true;
}

/** Archives it, or discards a temporary one. A second click while that runs does nothing. */
export async function archiveWorkerSession(workerId: string, item: SessionItem): Promise<void> {
  const key = `${workerId}:${item.id}`;
  if (leaving.has(key)) return;
  leaving.add(key);
  const failure = item.custom.temporary ? 'Couldn’t discard the session' : 'Couldn’t archive the session';
  await attempt(failure, async () => {
    if (!item.custom.temporary && !item.custom.worktreePath && !archiveStopsWork(item)) {
      await archiveIdle(workerId, item);
    } else if (await remove(workerId, item)) {
      patchWorkerItem(workerId, item.id, () => null);
    }
  });
  leaving.delete(key);
}

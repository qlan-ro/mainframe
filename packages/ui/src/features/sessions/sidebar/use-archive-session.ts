import { archiveStopsWork } from '@qlan-ro/mainframe-client-core/sessions/view-model/archive-decision';
import { archiveIdle } from './idle-archive';
import { confirmDiscardSession } from './confirm-discard-session';
import { useOpenWorkerSession } from './use-open-worker-session';
import { sessionRef } from '../runtime/worker-sessions';
import { listedThreadItemsToSessionItems } from '../view-model/task-chats';
import { pickArchiveFallback } from '../view-model/session-fallback';
import { useArchiving } from './undo-archive';
import { findByChatId } from '@/features/chat/orchestration/use-session-items';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import type { SessionItem } from '../view-model/chat-to-thread-custom';
import { useCallback } from 'react';
import { useAui } from '@assistant-ui/react';
import { mfToast } from '@/lib/toast';
import {
  requestWorktreeArchiveChoice,
  stageArchiveChoice,
  stageDiscard,
  takeArchiveChoice,
  takeDiscard,
} from '../runtime/archive-confirm-bridge';

const discardsStarted = new Set<string>();

/** Test seam — drain a remoteId between cases, mirroring ghost-chat-queue's clear helper. */
export function clearDiscardStarted(remoteId: string): void {
  discardsStarted.delete(remoteId);
}

export function useArchiveSession(item: SessionItem): () => void {
  const aui = useAui();
  const open = useOpenWorkerSession();

  return useCallback(() => {
    void (async () => {
      const remoteId = item.remoteId ?? item.id;
      const { worktreePath, temporary } = item.custom;
      if (temporary) return discard(remoteId, aui, item);
      let choice = { deleteWorktree: false };
      const busy = archiveStopsWork(item);
      if (worktreePath != null || busy) {
        const answer = await requestWorktreeArchiveChoice(remoteId, worktreePath, undefined, item.title, busy);
        if (answer === 'cancel') return;
        choice = answer;
      }
      if (!busy && !worktreePath) {
        const worker = getActiveDaemon().id;
        const active = leaveIfOpen(aui.threads, worker, remoteId, item.id);
        const restore = () => open(sessionRef(worker, { ...item, id: remoteId }));
        return archiveIdle(worker, item, active ? restore : undefined);
      }
      stageArchiveChoice(remoteId, choice);
      try {
        await aui.threadListItem.archive();
      } catch (err: unknown) {
        console.warn('[useArchiveSession] archive failed', { remoteId, err });
        mfToast.error('Couldn’t archive the session', {
          description: err instanceof Error ? err.message : 'Try again.',
        });
      } finally {
        takeArchiveChoice(remoteId);
      }
    })();
  }, [aui, item, open]);
}

async function discard(remoteId: string, aui: ReturnType<typeof useAui>, item: SessionItem) {
  if (discardsStarted.has(remoteId)) return;
  discardsStarted.add(remoteId);
  if (!(await confirmDiscardSession(item))) {
    discardsStarted.delete(remoteId);
    return;
  }
  stageDiscard(remoteId);
  try {
    await aui.threadListItem.delete();
  } catch (err) {
    discardsStarted.delete(remoteId);
    mfToast.error('Couldn’t discard the session', {
      description: err instanceof Error ? err.message : 'Try again.',
    });
  } finally {
    takeDiscard(remoteId);
  }
}

function leaveIfOpen(threads: ReturnType<typeof useAui>['threads'], worker: string, remoteId: string, id: string) {
  const { mainThreadId, threadItems } = threads.getState();
  const active = mainThreadId === id || findByChatId(threadItems, mainThreadId)?.remoteId === remoteId;
  if (active) {
    const pending = useArchiving.getState();
    const available = listedThreadItemsToSessionItems(threadItems).filter(
      (row) => row.remoteId !== remoteId && !pending.has(JSON.stringify([worker, row.remoteId ?? row.id])),
    );
    const next = pickArchiveFallback(available, new Set());
    if (next) void threads.switchToThread(next);
    else void threads.switchToNewThread();
  }
  return active;
}

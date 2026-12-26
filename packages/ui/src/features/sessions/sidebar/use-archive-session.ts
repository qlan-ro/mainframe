import { archiveAfterUndo } from './undo-archive';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { sessionRows } from '../runtime/session-rows';
import type { SessionItem } from '../view-model/chat-to-thread-custom';
import { sessionStatus } from '../view-model/session-status';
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

/** remoteIds with a discard currently in flight — cleared only on failure (see module docstring). */
const discardsStarted = new Set<string>();

/** Test seam — drain a remoteId between cases, mirroring ghost-chat-queue's clear helper. */
export function clearDiscardStarted(remoteId: string): void {
  discardsStarted.delete(remoteId);
}

export function useArchiveSession(
  remoteId: string,
  worktreePath: string | null | undefined,
  temporary: boolean,
  item?: SessionItem,
): () => void {
  const aui = useAui();

  return useCallback(() => {
    void (async () => {
      if (temporary) {
        if (discardsStarted.has(remoteId)) return; // already discarding — a double-click's second call
        discardsStarted.add(remoteId);
        stageDiscard(remoteId);
        try {
          await aui.threadListItem.delete();
        } catch (err: unknown) {
          discardsStarted.delete(remoteId); // let a genuine (non-double-click) retry through
          console.warn('[useArchiveSession] discard failed', { remoteId, err });
          mfToast.error('Could not discard the chat', {
            description: err instanceof Error ? err.message : 'Try again.',
          });
        } finally {
          // If aui threw before the adapter ever consumed the flag (e.g. a
          // status guard on the core), clear it here — otherwise it leaks in
          // the staged-discard set forever. A no-op once the
          // adapter already consumed it.
          takeDiscard(remoteId);
        }
        return;
      }
      let choice = { deleteWorktree: false };
      const busy = !!item && (sessionStatus(item.custom) !== 'idle' || !!item.custom.isRunning);
      if (worktreePath != null || busy) {
        const answer = await requestWorktreeArchiveChoice(
          remoteId,
          worktreePath ?? undefined,
          undefined,
          item?.title,
          busy,
        );
        if (answer === 'cancel') return;
        choice = answer;
      }
      if (item && !busy && !worktreePath) {
        const worker = getActiveDaemon().id;
        await archiveAfterUndo(worker, remoteId, item.title, async () => {
          const latest = sessionRows.all().get(remoteId)?.custom;
          if (
            getActiveDaemon().id !== worker ||
            latest?.worktreePath ||
            latest?.isRunning ||
            (latest?.displayStatus && latest.displayStatus !== 'idle')
          ) {
            mfToast.warning('The session changed. It wasn’t archived.');
            return;
          }
          try {
            await aui.threads.item({ id: item.id }).archive();
          } catch {
            mfToast.error('Couldn’t archive this session. Try again.');
          }
        });
        return;
      }
      stageArchiveChoice(remoteId, choice);
      try {
        await aui.threadListItem.archive();
      } catch (err: unknown) {
        console.warn('[useArchiveSession] archive failed', { remoteId, err });
        mfToast.error('Could not archive the chat', {
          description: err instanceof Error ? err.message : 'Try again.',
        });
      } finally {
        takeArchiveChoice(remoteId);
      }
    })();
  }, [remoteId, worktreePath, temporary, aui, item]);
}

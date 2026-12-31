import { create } from 'zustand';
import { mfToast } from '@/lib/toast';

const WINDOW_MS = 6000;
export const useArchiving = create<ReadonlySet<string>>(() => new Set<string>());

/** Ends the wait of each archive that can still be undone. */
const waiting = new Map<string, () => void>();
const keyOf = (worker: string, chat: string) => JSON.stringify([worker, chat]);

/** Archives a chat now if it only waits for an Undo, and answers once that is done. */
export function finishArchive(worker: string, chat: string): Promise<void> {
  const key = keyOf(worker, chat);
  if (!useArchiving.getState().has(key)) return Promise.resolve();
  return new Promise((resolve) => {
    const stop = useArchiving.subscribe((archiving) => {
      if (archiving.has(key)) return;
      stop();
      resolve();
    });
    waiting.get(key)?.();
  });
}

// The worker discards side chats and queued work on archive. An unarchive cannot recover them.
export async function archiveAfterUndo(
  worker: string,
  chat: string,
  title: string | undefined,
  archive: () => Promise<void>,
  undo?: () => void,
) {
  const key = keyOf(worker, chat);
  if (useArchiving.getState().has(key)) return;
  useArchiving.setState((current) => new Set(current).add(key), true);
  const id = 'archive-' + key;
  try {
    const proceed = await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(true), WINDOW_MS);
      waiting.set(key, () => {
        clearTimeout(timer);
        resolve(true);
      });
      mfToast.info('Session archived', {
        id,
        description: title,
        duration: WINDOW_MS,
        action: {
          label: 'Undo',
          onClick: () => {
            clearTimeout(timer);
            resolve(false);
          },
        },
      });
    });
    waiting.delete(key);
    mfToast.dismiss(id);
    if (proceed) await archive();
    else undo?.();
  } finally {
    useArchiving.setState((current) => {
      const next = new Set(current);
      next.delete(key);
      return next;
    }, true);
  }
}

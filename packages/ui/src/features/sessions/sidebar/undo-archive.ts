import { create } from 'zustand';
import { mfToast } from '@/lib/toast';

const WINDOW_MS = 6000;
export const useArchiving = create<ReadonlySet<string>>(() => new Set<string>());

// The worker discards side chats and queued work on archive. An unarchive cannot recover them.
export async function archiveAfterUndo(
  worker: string,
  chat: string,
  title: string | undefined,
  archive: () => Promise<void>,
  undo?: () => void,
) {
  const key = JSON.stringify([worker, chat]);
  if (useArchiving.getState().has(key)) return;
  useArchiving.setState((current) => new Set(current).add(key), true);
  const id = 'archive-' + key;
  try {
    const proceed = await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(true), WINDOW_MS);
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

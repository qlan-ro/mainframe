/** Finds the code that the comments in a draft are about again, whenever the files may have changed. */
import { useCallback, useEffect, useState } from 'react';
import {
  draftItemsOf,
  useDraftContent,
  useDraftItems,
} from '@/features/chat/composer/draft-content/draft-content-store';
import { useActiveThreadId } from '@/features/chat/runtime/use-active-thread-id';
import { useKnownDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { getWorkingDiff } from '@/lib/api/git';
import { useTreeSignals } from './use-tree-signals';

/** A file that could not be read makes no claim about its comments. */
async function readText(...file: Parameters<typeof getWorkingDiff>): Promise<string | undefined> {
  try {
    return (await getWorkingDiff(...file)).modified;
  } catch (error) {
    console.warn('[review] could not check the comments of a file', file[2], error);
    return undefined;
  }
}

async function placeNotes(threadId: string, filePath: string, text: string): Promise<void> {
  // It brings the diff editor's code along, which a composer alone should not load.
  const { locateNote } = await import('./locate-note');
  for (const item of draftItemsOf(threadId)) {
    if (item.kind !== 'code' || !item.anchor || item.filePath !== filePath) continue;
    useDraftContent.getState().locate(threadId, item.id, locateNote(item.anchor, text));
  }
}

/** `revision` asks for another look when it changes, such as when somebody starts to type the message. */
export function usePlaceDraftNotes(active: boolean, revision?: unknown): void {
  const threadId = useActiveThreadId();
  const port = useKnownDaemonPort();
  const { projectId, chatId, draftFolder } = useActiveIdentity();
  const items = useDraftItems(threadId);
  const files = [...new Set(items.flatMap((item) => (item.kind === 'code' && item.anchor ? [item.filePath] : [])))];
  const paths = JSON.stringify(files);
  const [attempt, setAttempt] = useState(0);
  const [reading, setReading] = useState(false);
  const refetch = useCallback(() => setAttempt((count) => count + 1), []);
  const wanted = active && files.length > 0 && threadId !== undefined && port != null && projectId !== undefined;

  useEffect(() => {
    if (!wanted) return;
    let stale = false;
    setReading(true);
    const reads = (JSON.parse(paths) as string[]).map(async (path) => {
      const text = await readText(port, projectId, path, { chatId, folder: draftFolder });
      if (!stale && text !== undefined) await placeNotes(threadId, path, text);
    });
    void Promise.all(reads).then(() => {
      if (!stale) setReading(false);
    });
    return () => {
      stale = true;
      setReading(false);
    };
  }, [wanted, paths, port, projectId, chatId, draftFolder, threadId, attempt, revision]);

  useTreeSignals({ active: wanted, reading, chatId, refetch });
}

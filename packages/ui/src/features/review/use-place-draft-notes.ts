/** Finds the code that the comments in a draft are about again, whenever the files may have changed. */
import { useCallback, useEffect, useState } from 'react';
import {
  draftItemsOf,
  useDraftContent,
  useDraftItems,
} from '@/features/chat/composer/draft-content/draft-content-store';
import { watchPlace } from '@/features/sessions/new-thread/draft-place';
import { useActiveThreadId } from '@/features/chat/runtime/use-active-thread-id';
import { useKnownDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { getFileForView } from '@/lib/api/files';
import { ApiRequestError } from '@/lib/api/http';
import { useTreeSignals } from './use-tree-signals';

/** Null for a file that is gone. One that could not be read makes no claim about its comments. */
async function readText(...file: Parameters<typeof getFileForView>): Promise<string | null | undefined> {
  try {
    return (await getFileForView(...file)).content;
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 404 && error.message === 'File not found') return null;
    console.warn('[review] could not check the comments of a file', file[2], error);
    return undefined;
  }
}

/** The daemon puts these in place of bytes that are not text. */
const isGarbled = (text: string, source: string) => text.includes('\uFFFD') && !source.includes('\uFFFD');

async function placeNotes(
  threadId: string,
  filePath: string,
  text: string | null,
  current: () => boolean,
): Promise<void> {
  // It brings the diff editor's code along, which a composer alone should not load.
  const { createNoteLocator } = await import('./locate-note');
  const locateNote = createNoteLocator(text);
  if (!current()) return;
  for (const item of draftItemsOf(threadId)) {
    if (item.kind !== 'code' || !item.anchor || item.filePath !== filePath) continue;
    const { anchor, startLine, endLine } = item;
    if (text !== null && isGarbled(text, anchor.source)) continue;
    const place = text === null ? { state: 'gone' as const, startLine, endLine } : locateNote(anchor);
    useDraftContent.getState().locate(threadId, item.id, place);
  }
}

const checks = new Map<string, () => Promise<unknown>>();
const SEND_WAITS_MS = 1000;

/** Looks at the files once more before a send. Undefined when the draft has no comments to check. */
export function checkDraftNotes(threadId: string): Promise<unknown> | undefined {
  const check = checks.get(threadId);
  if (!check || !draftItemsOf(threadId).some((item) => item.kind === 'code' && item.anchor)) return undefined;
  const checked = check().catch((error: unknown) => console.warn('[review] could not check the comments', error));
  return Promise.race([checked, new Promise((done) => setTimeout(done, SEND_WAITS_MS))]);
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

  const check = useCallback(
    async (isStale: () => boolean = () => false) => {
      if (!wanted) return;
      const here = watchPlace(threadId);
      const current = () => here() && !isStale();
      const reads = (JSON.parse(paths) as string[]).map(async (path) => {
        const text = await readText(port, projectId, path, { chatId, folder: draftFolder });
        if (current() && text !== undefined) await placeNotes(threadId, path, text, current);
      });
      await Promise.all(reads);
    },
    [wanted, paths, port, projectId, chatId, draftFolder, threadId],
  );

  useEffect(() => {
    if (!wanted) return;
    let stale = false;
    setReading(true);
    void check(() => stale).then(() => {
      if (!stale) setReading(false);
    });
    return () => {
      stale = true;
      setReading(false);
    };
  }, [wanted, check, attempt, revision]);

  useEffect(() => {
    if (!wanted) return;
    const own = () => check();
    checks.set(threadId, own);
    return () => {
      if (checks.get(threadId) === own) checks.delete(threadId);
    };
  }, [wanted, check, threadId]);

  useTreeSignals({ active: wanted, reading, chatId, refetch });
}

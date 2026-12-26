import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useWorkerSessions } from '@/features/sessions/runtime/worker-sessions';
import { chatIdOf, hasWaitingDrafts } from '@/features/sessions/new-thread/draft-carry';
import { useFileReferences } from '../file-reference/file-reference-store';
import { useSessionReferences } from '../composer/sessions/session-reference-store';
import { useComposerSegments } from '../composer/segments/segment-store';
import { useDraftContent } from '../composer/draft-content/draft-content-store';
import { useUnsentMessages } from '../composer/unsent/unsent-store';
import { writtenNow } from '../composer/unsent/open-composers';
import { isEmptyRest } from '../composer/draft-content/draft-rest';
import { settled, useHeldQueue, type HeldMessage } from '../composer/queue/held-queue-store';
import { WINDOW_ID } from '../composer/queue/held-row';
import { saveReturning, storeFile } from '../composer/queue/returning';
import { isEmptyDraft, parkedDrafts, type DraftStash } from './draft-stash';
import { stashOf } from './take-drafts';

function unsafe() {
  const now = Date.now();
  return (
    hasWaitingDrafts() ||
    useUnsentMessages.getState().entries.length ||
    Object.values(useHeldQueue.getState().byChat).some((rows) =>
      rows.some((row) => row.unsaved || settled(row, now).claim),
    ) ||
    Object.values(useComposerSegments.getState().byThread).some((c) => c.liveQuote || c.committed.length) ||
    Object.values(useDraftContent.getState().byThread).some((items) => items.length) ||
    Object.values(useSessionReferences.getState().byThread).some((refs) => Object.keys(refs).length) ||
    Object.keys(useFileReferences.getState().byThread).length
  );
}

async function returning([worker, id, draft]: [string, string, DraftStash]): Promise<[string, HeldMessage]> {
  const session = useWorkerSessions.getState().workers[worker]?.items.find((item) => item.id === id);
  if (session?.custom.temporary !== false || !isEmptyRest(draft.rest)) throw new Error('Cannot restore this session');
  const files = await Promise.all(draft.attachments.map(storeFile));
  return [
    id,
    {
      daemon: worker,
      projectId: session.custom.projectId,
      messageId: crypto.randomUUID(),
      content: draft.text,
      timestamp: new Date().toISOString(),
      // This field still holds it, until the restart that ends this window.
      back: { state: 'field', by: WINDOW_ID, files },
    },
  ];
}

export async function saveRestartDrafts() {
  if (unsafe()) throw new Error('Unsent message');
  const drafts = parkedDrafts().filter(([, , draft]) => !isEmptyDraft(draft));
  for (const field of writtenNow()) {
    if (!field.text && !field.attachments.length) continue;
    const id = chatIdOf(field.threadId);
    const draft = stashOf(field);
    if (!id || draft.attachments.length !== field.attachments.length) throw new Error('Incomplete draft');
    drafts.push([getActiveDaemon().id, id, draft]);
  }
  return saveReturning(await Promise.all(drafts.map(returning)));
}

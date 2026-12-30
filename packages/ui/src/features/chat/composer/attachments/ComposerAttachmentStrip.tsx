'use client';

/**
 * The cards of what the draft carries, above its text: its task, the files, then
 * captures, code and quotes, and the referenced file.
 *
 * aui owns the files (`ComposerPrimitive.Attachments` feeds one
 * `AttachmentPrimitive` context per pending file); the rest, and every note, is
 * in `draft-content-store.ts`.
 */
import { useEffect, useRef, useState } from 'react';
import { ComposerPrimitive, useAuiState } from '@assistant-ui/react';
import { usePlaceDraftNotes } from '@/features/review/use-place-draft-notes';
import { DraftTask } from '@/features/sessions/new-thread/DraftTask';
import { useDraftConfig } from '@/features/sessions/runtime/draft-config';
import { FileReferenceCard } from '../../file-reference/FileReferenceCard';
import { useFileReferences } from '../../file-reference/file-reference-store';
import { useActiveThreadId } from '../../runtime/use-active-thread-id';
import { isNewFile } from '../attachment-adapter';
import { referenceId, taskId } from '../draft-content/compose-message';
import { useDraftContent, useDraftItems } from '../draft-content/draft-content-store';
import { DraftCards } from '../draft-content/DraftCards';
import { FileCard } from './FileCard';
import type { InsertPasteAsText } from './use-long-text-paste';

function useFocusOnAdd() {
  const ref = useRef<HTMLDivElement>(null);
  const threadId = useActiveThreadId();
  const items = useDraftItems(threadId);
  const previous = useRef({ threadId, items });
  const [editing, setEditing] = useState<string>();
  useEffect(() => {
    const before = previous.current;
    previous.current = { threadId, items };
    if (threadId !== before.threadId) return setEditing(undefined);
    const last = items[items.length - 1];
    if (!last || last.kind === 'note' || items.length <= before.items.length) return;
    if (last.id === useDraftContent.getState().picked) return setEditing(last.id);
    ref.current
      ?.closest('[data-testid="chat-composer"]')
      ?.querySelector<HTMLElement>('[data-testid="chat-composer-input"]')
      ?.focus();
  }, [items, threadId]);
  return { ref, editing, setEditing };
}

/** A file added again takes back the note that lost it. */
function useAdoptedNotes(threadId: string | undefined, files: readonly { id: string; name: string }[]) {
  const items = useDraftItems(threadId);
  useEffect(() => {
    if (!threadId) return;
    const free = files.filter(({ id }) => isNewFile(id) && !items.some((item) => item.id === id));
    for (const item of items) {
      if (item.kind !== 'note' || item.on !== 'file' || files.some(({ id }) => id === item.id)) continue;
      const file = free.find(({ name }) => name === item.name);
      if (file) return useDraftContent.getState().adopt(threadId, item.id, file.id);
    }
  }, [threadId, items, files]);
}

/** Keeps the comments on their code while the message is written: a file may change before it is sent. */
function PlacedNotes() {
  const typing = useAuiState((s) => s.composer.text !== '');
  usePlaceDraftNotes(true, typing);
  return null;
}

/**
 * The strip itself. `empty:hidden` and the margin sit on the SAME element so an
 * empty strip costs no space. Past four rows it scrolls, with the fifth showing.
 */
export function ComposerAttachments({ insertAsText }: { insertAsText?: InsertPasteAsText }) {
  const threadId = useActiveThreadId();
  const noted = useDraftItems(threadId).some((item) => item.kind === 'code' && item.anchor);
  const files = useAuiState((s) => s.composer.attachments);
  const task = useDraftConfig(threadId ?? null)?.task;
  const chosen = useFileReferences((s) => (threadId ? s.byThread[threadId] : undefined));
  const { ref, editing, setEditing } = useFocusOnAdd();
  useAdoptedNotes(threadId, files);
  const present = [...files.map(({ id }) => id), task && taskId(task), chosen && referenceId(chosen)];
  const openOf = (id: string) => ({
    editing: editing === id,
    setEditing: (open: boolean) => setEditing(open ? id : undefined),
  });
  return (
    <div
      ref={ref}
      data-testid="composer-attachments"
      className="mb-2 flex max-h-53 flex-wrap gap-2 overflow-y-auto empty:hidden"
    >
      {threadId && task && <DraftTask threadId={threadId} task={task} {...openOf(taskId(task))} />}
      {threadId && (
        <ComposerPrimitive.Attachments>
          {({ attachment }) => <FileCard threadId={threadId} insertAsText={insertAsText} {...openOf(attachment.id)} />}
        </ComposerPrimitive.Attachments>
      )}
      {threadId && <DraftCards threadId={threadId} present={present} editing={editing} setEditing={setEditing} />}
      {threadId && chosen && <FileReferenceCard threadId={threadId} chosen={chosen} {...openOf(referenceId(chosen))} />}
      {noted && <PlacedNotes />}
    </div>
  );
}

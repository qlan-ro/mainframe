'use client';

/**
 * What the draft carries above its quotes and text (C14): its task, the pending files
 * and images, then the preview captures and code annotations. Selections open inline.
 *
 * aui owns the files (`ComposerPrimitive.Attachments` feeds one
 * `AttachmentPrimitive` context per pending file); the rest is
 * `draft-content-store.ts`. The adapters it needs from aui's attachment state
 * (`useAttachmentSrc`, `AttachmentPreviewDialog`) stay in the vendored
 * `components/ui/assistant-ui/attachment.tsx`.
 */
import { useEffect, useRef, useState } from 'react';
import { AttachmentPrimitive, ComposerPrimitive, useAui, useAuiState } from '@assistant-ui/react';
import { AttachmentPreviewDialog, useAttachmentSrc } from '@/components/ui/assistant-ui/attachment';
import { AttachmentTrigger } from '@/components/ui/attachment';
import { formatBytes } from '@/features/viewers/viewer-status';
import { usePlaceDraftNotes } from '@/features/review/use-place-draft-notes';
import { fileExtMeta } from '../../messages/file-ext-colors';
import { useActiveThreadId } from '../../runtime/use-active-thread-id';
import { DraftTask } from '@/features/sessions/new-thread/DraftTask';
import { useDraftItems } from '../draft-content/draft-content-store';
import { DraftContentTiles } from '../draft-content/DraftContentTiles';
import { FileReferenceTile } from '../../file-reference/FileReferenceTile';
import { DraftTile, ExtensionLead, RemoveTileButton, ThumbLead } from '../draft-content/DraftTile';
import { useImageSize } from '../draft-content/use-image-size';

import { PASTED_TEXT_MEDIA_TYPE } from '../../pasted-text';
import { PastedTextPreview } from '../../messages/PastedTextPreview';
import type { InsertPasteAsText } from './use-long-text-paste';

function ComposerPastedTextPreview({ file, insertAsText }: { file: File; insertAsText?: InsertPasteAsText }) {
  const { attachment } = useAui();
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <PastedTextPreview
      name={file.name}
      load={() => file.text()}
      onInsert={
        insertAsText &&
        ((text) => {
          const input = trigger.current?.closest('form')?.querySelector<HTMLElement>('[data-mf-composer-input]');
          insertAsText(file, text, async () => {
            await attachment.remove();
            input?.focus();
          });
        })
      }
    >
      <AttachmentTrigger
        type="button"
        ref={trigger}
        data-testid="composer-attachment-preview"
        aria-label={`Preview ${file.name}`}
        className="rounded-[9px] focus-visible:focus-line-inset"
      />
    </PastedTextPreview>
  );
}

function ComposerAttachmentTile({ insertAsText }: { insertAsText?: InsertPasteAsText }) {
  const type = useAuiState((s) => s.attachment.type);
  const name = useAuiState((s) => s.attachment.name);
  const file = useAuiState((s) => s.attachment.file);
  const status = useAuiState((s) => s.attachment.status);
  const state = status?.type === 'running' ? 'processing' : status?.type === 'incomplete' ? 'error' : 'done';
  const bytes = file?.size;
  const src = useAttachmentSrc();
  const isImage = type === 'image';
  const dimensions = useImageSize(isImage ? src : undefined);
  const size = bytes == null ? undefined : formatBytes(bytes);
  const kind = isImage ? dimensions : undefined;
  const metadata = [kind, size].filter(Boolean).join(' · ') || (isImage ? 'Image' : fileExtMeta(name).label);
  const detail =
    state === 'processing'
      ? 'Reading file…'
      : status?.type === 'incomplete'
        ? status.message || 'Read failed'
        : metadata;

  return (
    <DraftTile
      testId="composer-attachment-tile"
      lead={isImage ? <ThumbLead src={src} /> : <ExtensionLead name={name} />}
      title={name}
      state={state}
      detail={detail}
      full={`${name} · ${detail}`}
      remove={
        <AttachmentPrimitive.Remove asChild>
          <RemoveTileButton data-testid="composer-attachment-remove" label={`Remove ${name}`} />
        </AttachmentPrimitive.Remove>
      }
    >
      {state === 'done' && file?.type === PASTED_TEXT_MEDIA_TYPE && (
        <ComposerPastedTextPreview file={file} insertAsText={insertAsText} />
      )}
      {state === 'done' && isImage && (
        <AttachmentPreviewDialog>
          <AttachmentTrigger
            type="button"
            data-testid="composer-attachment-preview"
            aria-label={`Preview ${name}`}
            className="rounded-[9px] focus-visible:focus-line-inset"
          />
        </AttachmentPreviewDialog>
      )}
    </DraftTile>
  );
}

function useFocusOnAdd() {
  const ref = useRef<HTMLDivElement>(null);
  const threadId = useActiveThreadId();
  const items = useDraftItems(threadId);
  const previous = useRef({ threadId, items });
  const [editing, setEditing] = useState<string>();
  useEffect(() => {
    const before = previous.current;
    previous.current = { threadId, items };
    if (threadId !== before.threadId || items.length <= before.items.length) return;
    const last = items[items.length - 1];
    if (last?.selection && !before.items.some((item) => item.id === last.id)) {
      setEditing(last.id);
      return;
    }
    ref.current
      ?.closest('[data-testid="chat-composer"]')
      ?.querySelector<HTMLElement>('[data-testid="chat-composer-input"]')
      ?.focus();
  }, [items, threadId]);
  return { ref, editing, setEditing };
}

/** Keeps the comments on their code while the message is written: a file may change before it is sent. */
function PlacedNotes() {
  const typing = useAuiState((s) => s.composer.text !== '');
  usePlaceDraftNotes(true, typing);
  return null;
}

/**
 * The strip itself. `empty:hidden` and the margin sit on the SAME element so an
 * empty strip costs no space. Past four rows it
 * scrolls, with the fifth showing. Lines being written about get more room.
 */
export function ComposerAttachments({ insertAsText }: { insertAsText?: InsertPasteAsText }) {
  const threadId = useActiveThreadId();
  const noted = useDraftItems(threadId).some((item) => item.kind === 'code' && item.anchor);
  const { ref, editing, setEditing } = useFocusOnAdd();
  return (
    <div
      ref={ref}
      data-testid="composer-attachments"
      data-editing={editing !== undefined || undefined}
      className="mb-2 flex max-h-53 data-editing:max-h-[min(24rem,45vh)] flex-wrap gap-2 overflow-y-auto empty:hidden"
    >
      {threadId && <DraftTask threadId={threadId} />}
      <ComposerPrimitive.Attachments>
        {() => <ComposerAttachmentTile insertAsText={insertAsText} />}
      </ComposerPrimitive.Attachments>
      <DraftContentTiles editing={editing} setEditing={setEditing} />
      <FileReferenceTile />
      {noted && <PlacedNotes />}
    </div>
  );
}

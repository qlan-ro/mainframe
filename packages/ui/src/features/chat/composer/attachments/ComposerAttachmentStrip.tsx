'use client';

/**
 * What the draft carries above its quotes and text (C14): the pending files
 * and images, then the preview captures and code annotations. One tile shape
 * for all (`draft-content/DraftTile.tsx`); they wrap.
 *
 * aui owns the files (`ComposerPrimitive.Attachments` feeds one
 * `AttachmentPrimitive` context per pending file); the rest is
 * `draft-content-store.ts`. The adapters it needs from aui's attachment state
 * (`useAttachmentSrc`, `AttachmentPreviewDialog`) stay in the vendored
 * `components/ui/assistant-ui/attachment.tsx`.
 */
import { useEffect, useRef } from 'react';
import { AttachmentPrimitive, ComposerPrimitive, useAui, useAuiState } from '@assistant-ui/react';
import { AttachmentPreviewDialog, useAttachmentSrc } from '@/components/ui/assistant-ui/attachment';
import { formatBytes } from '@/features/viewers/viewer-status';
import { fileExtMeta } from '../../messages/file-ext-colors';
import { useActiveThreadId } from '../../runtime/use-active-thread-id';
import { useDraftItems } from '../draft-content/draft-content-store';
import { DraftContentTiles } from '../draft-content/DraftContentTiles';
import { DraftTile, ExtensionLead, RemoveTileButton, ThumbLead } from '../draft-content/DraftTile';
import { useImageSize } from '../draft-content/use-image-size';

import { isPastedTextName } from '../../pasted-text';
import { PastedTextPreview } from '../../messages/PastedTextPreview';
import { readLiveComposerState } from '../read-live-composer-state';

function ComposerPastedTextPreview({ file }: { file: File }) {
  const { attachment, composer } = useAui();
  return (
    <PastedTextPreview
      name={file.name}
      load={() => file.text()}
      onInsert={(text) => {
        const draft = readLiveComposerState(composer).text;
        composer.setText(draft ? `${draft}\n${text}` : text);
        attachment.remove();
      }}
    >
      <button
        type="button"
        data-testid="composer-attachment-preview"
        aria-label={`Preview ${file.name}`}
        className="absolute inset-0 z-10 rounded-[9px] focus-visible:focus-line-inset"
      />
    </PastedTextPreview>
  );
}

function ComposerAttachmentTile() {
  const type = useAuiState((s) => s.attachment.type);
  const name = useAuiState((s) => s.attachment.name);
  const file = useAuiState((s) => s.attachment.file);
  const bytes = file?.size;
  const src = useAttachmentSrc();
  const isImage = type === 'image';
  const dimensions = useImageSize(isImage ? src : undefined);
  const size = bytes == null ? undefined : formatBytes(bytes);
  const kind = isImage ? dimensions : undefined;
  const detail = [kind, size].filter(Boolean).join(' · ') || (isImage ? 'Image' : fileExtMeta(name).label);

  return (
    <DraftTile
      testId="composer-attachment-tile"
      lead={isImage ? <ThumbLead src={src} /> : <ExtensionLead name={name} />}
      title={name}
      detail={detail}
      full={`${name} · ${detail}`}
      remove={
        <AttachmentPrimitive.Remove asChild>
          <RemoveTileButton data-testid="composer-attachment-remove" label={`Remove ${name}`} />
        </AttachmentPrimitive.Remove>
      }
    >
      {file && isPastedTextName(name) && <ComposerPastedTextPreview file={file} />}
      {isImage && (
        <AttachmentPreviewDialog>
          <button
            type="button"
            data-testid="composer-attachment-preview"
            aria-label={`Preview ${name}`}
            className="absolute inset-0 z-10 rounded-[9px] focus-visible:focus-line-inset"
          />
        </AttachmentPreviewDialog>
      )}
    </DraftTile>
  );
}

/** A new tile from the workspace brings the caret to the field below it, as a new quote does. */
function useFocusFieldOnAdd() {
  const ref = useRef<HTMLDivElement>(null);
  const count = useDraftItems(useActiveThreadId()).length;
  const shown = useRef(count);
  useEffect(() => {
    const added = count > shown.current;
    shown.current = count;
    if (!added) return;
    ref.current
      ?.closest('[data-testid="chat-composer"]')
      ?.querySelector<HTMLTextAreaElement>('[data-testid="chat-composer-input"]')
      ?.focus();
  }, [count]);
  return ref;
}

/**
 * The strip itself. `empty:hidden` and the margin sit on the SAME element so an
 * empty strip costs no space. Past four rows it
 * scrolls, with the fifth showing.
 */
export function ComposerAttachments() {
  const ref = useFocusFieldOnAdd();
  return (
    <div
      ref={ref}
      data-testid="composer-attachments"
      className="mb-2 flex max-h-53 flex-wrap gap-2 overflow-y-auto empty:hidden"
    >
      <ComposerPrimitive.Attachments>{() => <ComposerAttachmentTile />}</ComposerPrimitive.Attachments>
      <DraftContentTiles />
    </div>
  );
}

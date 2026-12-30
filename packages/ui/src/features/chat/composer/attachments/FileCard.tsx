'use client';

/** A file, picture or pasted text of the draft. */
import { useEffect, useState } from 'react';
import { AttachmentPrimitive, useAui, useAuiState } from '@assistant-ui/react';
import { AttachmentPreviewDialog, useAttachmentSrc } from '@/components/ui/assistant-ui/attachment';
import { Button } from '@/components/ui/button';
import { formatBytes } from '@qlan-ro/mainframe-client-core/format-bytes';
import { fileExtMeta } from '../../messages/file-ext-colors';
import { PastedTextPreview } from '../../messages/PastedTextPreview';
import { PASTED_TEXT_MEDIA_TYPE } from '../../pasted-text';
import { originalOf } from '../shrink-picture';
import { useComposerCard } from '../composer-card-context';
import { ExtensionLead, RemoveTileButton, ThumbLead } from '../draft-content/DraftTile';
import { useDraftContent } from '../draft-content/draft-content-store';
import { NoteCard, type NoteOpen } from '../draft-content/NoteCard';
import { useNoteOn } from '../draft-content/use-note-on';
import { useImageSize } from '../draft-content/use-image-size';
import { useChatExtras } from '../../runtime/chat-extras';
import { forgetUpload } from '../../outbox/forget-upload';
import type { InsertPasteAsText } from './use-long-text-paste';

const PASTE_START = 600;

interface PastedTextProps {
  threadId: string;
  file: File;
  note: string;
  insertAsText?: InsertPasteAsText;
}

function PastedText({ threadId, file, note, insertAsText }: PastedTextProps) {
  const { attachment } = useAui();
  const id = useAuiState((s) => s.attachment.id);
  const composer = useComposerCard();
  const [start, setStart] = useState('');
  useEffect(() => {
    let current = true;
    void file
      .slice(0, PASTE_START)
      .text()
      .then((text) => current && setStart(text));
    return () => {
      current = false;
    };
  }, [file]);
  const insert =
    insertAsText &&
    ((text: string) =>
      insertAsText({ file, id, note }, text, async () => {
        useDraftContent.getState().remove(threadId, id);
        await attachment.remove();
        composer?.querySelector<HTMLElement>('[data-mf-composer-input]')?.focus();
      }));
  return (
    <div className="space-y-1.5 rounded-md bg-muted px-3 py-2">
      <pre className="max-h-32 overflow-hidden font-mono text-meta wrap-anywhere whitespace-pre-wrap">{start}</pre>
      <PastedTextPreview name={file.name} load={() => file.text()} onInsert={insert}>
        <Button type="button" variant="outline" size="xs" data-testid="composer-attachment-preview">
          Show all
        </Button>
      </PastedTextPreview>
    </div>
  );
}

function Picture({ name, src }: { name: string; src?: string }) {
  return (
    <AttachmentPreviewDialog>
      <button
        type="button"
        data-testid="composer-attachment-preview"
        aria-label={`Preview ${name}`}
        className="block w-fit max-w-full rounded-md focus-visible:focus-line-inset"
      >
        <img src={src} alt="" className="max-h-52 max-w-full rounded-md object-contain" />
      </button>
    </AttachmentPreviewDialog>
  );
}

function useFileFacts(isImage: boolean, src: string | undefined) {
  const name = useAuiState((s) => s.attachment.name);
  const file = useAuiState((s) => s.attachment.file);
  const dimensions = useImageSize(isImage ? src : undefined);
  const size = file && formatBytes(file.size);
  return [dimensions, size].filter(Boolean).join(' · ') || (isImage ? 'Image' : fileExtMeta(name).label);
}

function useFileStatus() {
  const status = useAuiState((s) => s.attachment.status);
  if (status?.type === 'running') return { state: 'processing', text: 'Reading file…' } as const;
  if (status?.type === 'incomplete') return { state: 'error', text: status.message || 'Read failed' } as const;
  return undefined;
}

export function FileCard({
  threadId,
  insertAsText,
  ...open
}: { threadId: string; insertAsText?: InsertPasteAsText } & NoteOpen) {
  const id = useAuiState((s) => s.attachment.id);
  const name = useAuiState((s) => s.attachment.name);
  const attachment = useAuiState((s) => s.attachment);
  const { file } = attachment;
  const port = useChatExtras()?.port;
  const isImage = useAuiState((s) => s.attachment.type === 'image');
  const src = useAttachmentSrc();
  const facts = useFileFacts(isImage, src);
  const status = useFileStatus();
  const original = originalOf(file);
  const smaller = original && `Made smaller from ${original.width}×${original.height}, ${formatBytes(original.bytes)}`;
  const note = useNoteOn(threadId, { on: 'file', id, name });
  return (
    <NoteCard
      testId="composer-attachment-tile"
      lead={isImage ? <ThumbLead src={src} /> : <ExtensionLead name={name} />}
      title={name}
      status={status}
      remark={smaller && 'Made smaller'}
      where={[`${name} · ${status?.text ?? facts}`, smaller].filter(Boolean).join('\n')}
      preview={
        <div className="space-y-1">
          {isImage && <Picture name={name} src={src} />}
          {file?.type === PASTED_TEXT_MEDIA_TYPE && (
            <PastedText threadId={threadId} file={file} note={note.note} insertAsText={insertAsText} />
          )}
          <p className="px-1 text-meta text-muted-foreground wrap-anywhere">{`${name} · ${facts}`}</p>
          {smaller && <p className="px-1 text-meta text-muted-foreground">{smaller}</p>}
        </div>
      }
      remove={
        <AttachmentPrimitive.Remove asChild>
          <RemoveTileButton
            data-testid="composer-attachment-remove"
            label={`Remove ${name}`}
            onClick={() => {
              useDraftContent.getState().remove(threadId, id);
              if (port) forgetUpload(port, threadId, attachment);
            }}
          />
        </AttachmentPrimitive.Remove>
      }
      {...note}
      {...open}
    />
  );
}

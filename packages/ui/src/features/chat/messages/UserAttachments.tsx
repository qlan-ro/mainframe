/// <reference lib="esnext.typedarrays" />
/**
 * UserAttachments — the user turn's native attachment row, on the v2 chat kit.
 *
 * One row through assistant-ui's `MessagePrimitive.Attachments`; each tile is the
 * kit's `Attachment` compound (aui supplies the attachment state, the kit the
 * pixels). Per attachment:
 *   - image → `AttachmentMedia variant="image"` inside an `AttachmentTrigger`
 *     that opens aui's preview Dialog, plus the sandbox-capture CONTEXT (CSS
 *     selector / annotation) when the attachment matches a meta.captures row.
 *   - file  → an ext-tinted `AttachmentMedia` + name/size, size from
 *     meta.attachmentPreviews.
 *
 * The hand-rolled thumbnail and file pill are gone; the ext accent survives as a
 * tint on the media tile, which is the only per-extension signal the kit lacks.
 *
 * Capture images are projected into message.attachments by convert-message (with
 * their image content for the preview); regular images stay plain image parts
 * (InlineImageThumbs), so they are not duplicated here.
 */
import type { MouseEvent } from 'react';
import { FadeLabel } from '@/components/ui/fade-label';
import { MessagePrimitive, useAuiState } from '@assistant-ui/react';
import {
  Attachment,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
  AttachmentTrigger,
} from '@/components/ui/attachment';
import { useMainframeMeta } from '../view-model/message-data';
import { extTint, fileExtMeta } from './file-ext-colors';
import { AttachmentPreviewDialog, useAttachmentSrc } from '@/components/ui/assistant-ui/attachment';
import { TruncatedWithTooltip } from '@/components/ui/truncated-with-tooltip';

import { useSideChatScope } from '@/features/side-chat/side-chat-scope';
import { useKnownDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { getAttachment } from '@/lib/api/attachments';
import { PASTED_TEXT_MEDIA_TYPE } from '../pasted-text';
import { PastedTextPreview } from './PastedTextPreview';
import { SentFile } from './SentFile';

function SentPasteTrigger({ name, id }: { name: string; id: string }) {
  const port = useKnownDaemonPort();
  const remoteId = useAuiState((s) => s.threadListItem?.remoteId);
  const chatId = useSideChatScope()?.sideChatId ?? remoteId;

  async function load() {
    if (port == null || !chatId) throw new Error('Session is unavailable');
    const { data } = await getAttachment(port, chatId, id);
    if (Uint8Array.fromBase64) return new TextDecoder().decode(Uint8Array.fromBase64(data));
    const binary = atob(data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  return (
    <PastedTextPreview name={name} load={load}>
      <AttachmentTrigger aria-label={`Preview ${name}`} data-testid="chat-pasted-text-preview" />
    </PastedTextPreview>
  );
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function openTile({ currentTarget }: MouseEvent<HTMLElement>) {
  currentTarget.parentElement?.querySelector<HTMLElement>('[data-slot=attachment-trigger]')?.click();
}

// ── File tile ────────────────────────────────────────────────────────────────
function FilePill({ name }: { name: string }) {
  const meta = useMainframeMeta();
  const id = useAuiState((s) => s.attachment.id);
  const preview = meta.attachmentPreviews?.find((p) => (p.id ? p.id === id : p.name === name));
  const sizeBytes = preview?.sizeBytes;
  const m = fileExtMeta(name);

  return (
    <Attachment data-testid={`chat-user-attachment-${name}`} size="sm">
      {preview?.id && !meta.pending && preview.mediaType !== PASTED_TEXT_MEDIA_TYPE && <SentFile id={id} name={name} />}
      {preview?.id && !meta.pending && preview.mediaType === PASTED_TEXT_MEDIA_TYPE && (
        <SentPasteTrigger name={name} id={id} />
      )}
      {/* The ext accent is decorative file-type recognition and has no token —
          globals.css defines none per extension (see file-ext-colors.ts). */}
      <AttachmentMedia style={{ background: extTint(m.color) }}>
        <span className="font-mono text-xs font-bold" style={{ color: m.color }}>
          .{m.ext}
        </span>
      </AttachmentMedia>
      {/* Above the overlay, so a cut-off name can be pointed at. A press goes on to the overlay under it. */}
      <AttachmentContent className="relative z-20" onClick={openTile}>
        <AttachmentTitle>
          <FadeLabel>{name}</FadeLabel>
        </AttachmentTitle>
        <AttachmentDescription>
          {m.label}
          {sizeBytes != null && ` · ${formatSize(sizeBytes)}`}
        </AttachmentDescription>
      </AttachmentContent>
    </Attachment>
  );
}

// ── Image tile (+ optional capture context) ──────────────────────────────────
function ImageAttachment({ name }: { name: string }) {
  const src = useAttachmentSrc();
  const meta = useMainframeMeta();
  const capture = meta.captures?.find((c) => c.imageName === name);
  // A bare image attachment (no capture context) needs no chrome — just the
  // clickable thumb. A capture carries its selector/annotation alongside.
  const hasContext = !!capture?.selector || !!capture?.annotation;

  // 40px thumb at either size. Re-declares the primitive's OWN group modifiers —
  // a bare `w-10` stacks behind them instead of replacing them.
  const media = (
    <AttachmentMedia
      variant="image"
      className="group-data-[size=sm]/attachment:w-10 group-data-[size=xs]/attachment:w-10"
    >
      {src && <img src={src} alt="" />}
    </AttachmentMedia>
  );

  if (!hasContext) {
    // v1 parity: a bare image is JUST the clickable thumb — no card chrome
    // around a lone 40px thumbnail.
    return (
      <Attachment
        data-testid={`chat-user-attachment-${name}`}
        size="sm"
        className="min-w-0 border-0 bg-transparent has-data-[slot=attachment-media]:p-0"
      >
        <AttachmentPreviewDialog>
          <AttachmentTrigger aria-label="Open image" />
        </AttachmentPreviewDialog>
        {media}
      </Attachment>
    );
  }

  return (
    // v1 parity (design 7.13): a compact tinted chip, not a white card — tight
    // xs paddings, muted wash, 250px cap.
    <Attachment
      data-testid={`chat-user-attachment-${name}`}
      size="xs"
      className="max-w-[250px] border-border/60 bg-muted/60"
    >
      <AttachmentPreviewDialog>
        <AttachmentTrigger aria-label="Open image" />
      </AttachmentPreviewDialog>
      {media}
      {/* Above the trigger's `absolute inset-0` overlay, which would otherwise
          swallow hover and keep the selector's tooltip from ever opening. */}
      <AttachmentContent className="relative z-20">
        {capture?.selector && (
          <TruncatedWithTooltip
            data-testid="chat-capture-selector"
            text={capture.selector}
            // `block` is load-bearing: `truncate` is inert on an inline box, and
            // AttachmentContent is a block container (so is the kit's own title).
            className="block font-mono text-xs font-medium text-mf-code-fn"
            contentClassName="font-mono break-all"
          />
        )}
        {capture?.annotation && (
          <AttachmentDescription>
            <FadeLabel>{capture.annotation}</FadeLabel>
          </AttachmentDescription>
        )}
      </AttachmentContent>
    </Attachment>
  );
}

// ── Dispatch one attachment by type ──────────────────────────────────────────
function MessageAttachmentTile() {
  const type = useAuiState((s) => s.attachment.type);
  const name = useAuiState((s) => s.attachment.name);
  return type === 'image' ? <ImageAttachment name={name} /> : <FilePill name={name} />;
}

/** Right-aligned wrap row; renders nothing when the message has no attachments. */
export function UserAttachments() {
  return (
    // `ml-auto` is load-bearing: MessageContent end-aligns only `data-slot`
    // children, so without it this max-w-[75%] box sits LEFT and the chips
    // right-align inside it — stranded at the 75% mark instead of the edge.
    <div
      data-testid="chat-user-attachments"
      className="ml-auto flex max-w-[75%] flex-wrap justify-end gap-2 empty:hidden"
    >
      <MessagePrimitive.Attachments>{() => <MessageAttachmentTile />}</MessagePrimitive.Attachments>
    </div>
  );
}

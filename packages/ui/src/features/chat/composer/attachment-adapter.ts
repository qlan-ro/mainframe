/**
 * The native assistant-ui `AttachmentAdapter` (registered at the runtime's
 * `adapters.attachments`). Reads a file into a data URL as a pending image/
 * document part; the actual daemon upload happens on send in the controller.
 *
 * Ported from the desktop adapter. The native composer swallows a rejected
 * `add()` (the dropzone only `console.error`s it; the button path doesn't catch
 * at all), so we surface the >5 MB rejection ourselves via `toast.error` before
 * re-throwing — otherwise an oversized drop fails with no user signal. A picture
 * that large is made smaller instead (`shrink-picture.ts`).
 */
import type {
  Attachment,
  AttachmentAdapter,
  PendingAttachment,
  CompleteAttachment,
  AppendMessage,
} from '@assistant-ui/react';
import { mfToast } from '@/lib/toast';
import type { UploadAttachmentItem } from '../../../lib/api/attachments';
import { openPicture, originalOf, shrinkPicture, withOriginal } from './shrink-picture';

export const FILE_SIZE_LIMIT_MB = 5;
export const MAX_ATTACHMENT_SIZE = FILE_SIZE_LIMIT_MB * 1024 * 1024;

// assistant-ui's fileMatchesAccept treats only the literal '*' as a universal
// wildcard; the MIME-style '*/*' rejects every file.
const ACCEPT_ALL = '*';

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error(reader.error?.message ?? 'Couldn’t read the file'));
    reader.readAsDataURL(file);
  });
}

function dataUrlOf(content: PendingAttachment['content']): RegExpExecArray | null {
  const part = content?.[0];
  const dataUrl = part?.type === 'image' ? part.image : part?.type === 'text' ? part.text : undefined;
  return dataUrl ? /^data:([^;]+);base64,(.*)$/.exec(dataUrl) : null;
}

/**
 * Maps CompleteAttachment items (stored as data URLs) to the upload payload the
 * daemon expects. Lives here because this module owns the data-URL format.
 *
 * `sizeBytes` and `kind` are omitted — the daemon route derives both from the
 * `mediaType` and uploaded bytes when the fields are absent (Zod marks them
 * optional), so we skip the brittle client-side *3/4 base64 math.
 */
export function toUploadItems(attachments: AppendMessage['attachments']): UploadAttachmentItem[] {
  const items: UploadAttachmentItem[] = [];
  for (const att of attachments ?? []) {
    const m = dataUrlOf(att.content);
    if (!m) continue;
    items.push({
      name: att.name,
      mediaType: m[1]!,
      data: m[2]!,
    });
  }
  return items;
}

/** The reverse of `toUploadItems`, for a message that no composer holds. */
export function toAttachment({ name, mediaType, data }: UploadAttachmentItem, index: number): CompleteAttachment {
  const url = `data:${mediaType};base64,${data}`;
  const isImage = mediaType.startsWith('image/');
  return {
    id: String(index),
    type: isImage ? 'image' : 'document',
    name,
    contentType: mediaType,
    content: [isImage ? { type: 'image', image: url } : { type: 'text', text: url }],
    status: { type: 'complete' },
  };
}

const ids = new WeakMap<File, string>();
const carried = new Set<string>();
/** The id its card keeps when it is added again, by which its note finds it. */
export const idOf = (file: File): string | undefined => ids.get(file);
export function withId(file: File, id?: string): File {
  if (id) {
    ids.set(file, id);
    carried.add(id);
  }
  return file;
}
/** Added by the person just now, not brought back with a message. */
export const isNewFile = (id: string): boolean => !carried.has(id);

const read = new WeakMap<File, string>();
/** What a file from `fileOf` holds, in base64. Undefined while only the disk has it. */
export const dataOf = (file: File): string | undefined => read.get(file);

/** An attachment as a file to add again, from what was already read: the one on disk may have changed or gone since. */
export function fileOf({ id, name, contentType, content, file }: Attachment): File | undefined {
  const m = dataUrlOf(content);
  if (!m) return file && withId(file, id);
  const bytes = Uint8Array.from(atob(m[2]!), (byte) => byte.charCodeAt(0));
  const again = new File([bytes], name, { type: contentType ?? m[1]! });
  read.set(again, m[2]!);
  withOriginal(again, originalOf(file));
  return withId(again, id);
}

function refuse(file: File): never {
  const message = `"${file.name}" is too large. Max file size is ${FILE_SIZE_LIMIT_MB}MB.`;
  mfToast.error(message);
  throw new Error(message);
}

export function createAttachmentAdapter() {
  return {
    accept: ACCEPT_ALL,
    async *add({ file }) {
      const isImage = file.type.startsWith('image/');
      const large = file.size > MAX_ATTACHMENT_SIZE;
      const picture = large && isImage ? await openPicture(file).catch(() => undefined) : undefined;
      if (large && !picture) refuse(file);
      const pending = {
        id: idOf(file) ?? crypto.randomUUID(),
        type: isImage ? 'image' : 'document',
        name: file.name,
        contentType: file.type || 'application/octet-stream',
        file,
      };
      yield { ...pending, status: { type: 'running', reason: 'uploading', progress: 0 } } satisfies PendingAttachment;
      const sent = picture ? await shrinkPicture(picture, file, MAX_ATTACHMENT_SIZE) : file;
      if (!sent) return refuse(file);
      const dataUrl = await readFileAsDataUrl(sent);
      yield {
        ...pending,
        ...(picture && { name: sent.name, contentType: sent.type, file: sent }),
        content: isImage ? [{ type: 'image', image: dataUrl }] : [{ type: 'text', text: dataUrl }],
        status: { type: 'requires-action', reason: 'composer-send' },
      } satisfies PendingAttachment;
    },
    async remove() {},
    async send(attachment) {
      return toCompleteAttachment(attachment);
    },
  } satisfies AttachmentAdapter;
}

/**
 * The adapter never does real network I/O on `send` (the daemon upload
 * happens later, in the controller) — resolving a pending attachment is just
 * this status flip. Exported so `use-submit-composition.ts` can produce the
 * `CompleteAttachment[]` the native `append()` type requires without an
 * adapter round-trip (composer.send() is bypassed there — see its docstring).
 *
 * The `File` rides through the flip so a failed send can re-add the exact same
 * files to the composer (use-chat-thread-runtime's restore) without stashing
 * the bytes anywhere.
 */
function isCompleteAttachment(attachment: PendingAttachment | CompleteAttachment): attachment is CompleteAttachment {
  return attachment.status.type === 'complete';
}

export function toCompleteAttachment(attachment: PendingAttachment | CompleteAttachment): CompleteAttachment {
  if (isCompleteAttachment(attachment)) return attachment;
  return {
    id: attachment.id,
    type: attachment.type,
    name: attachment.name,
    contentType: attachment.contentType,
    content: attachment.content ?? [],
    status: { type: 'complete' },
    ...(attachment.file ? { file: attachment.file } : {}),
  };
}

export function isAttachmentUnready(attachment: PendingAttachment | CompleteAttachment): boolean {
  return attachment.status?.type === 'running' || attachment.status?.type === 'incomplete';
}

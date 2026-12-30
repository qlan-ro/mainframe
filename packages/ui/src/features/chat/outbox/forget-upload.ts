import type { Attachment } from '@assistant-ui/react';
import { boxOf, chatIdOf } from '@/features/sessions/new-thread/unsent-in-chat';
import { removeAttachment } from '@/lib/api/attachments';
import { dataOf, toUploadItems } from '../composer/attachment-adapter';
import { uploadsIn } from './keep-box';
import { placedIn } from './outbox';

/** The person takes a file out of the message box: the daemon forgets the copy it has from an earlier try. */
export function forgetUpload(port: number, threadId: string, attachment: Attachment): void {
  const chat = chatIdOf(threadId) ?? threadId;
  const rows = placedIn(chat);
  const [file] = toUploadItems([{ ...attachment, content: attachment.content ?? [], status: { type: 'complete' } }]);
  // One that may have arrived still shows its files in the conversation.
  if (!file || rows.some(({ maybe }) => maybe)) return;
  const upload = uploadsIn(rows)(file);
  const same = boxOf(chat).attachments.filter((other) => other.name === file.name && dataOf(other) === file.data);
  if (!upload || same.length > 1) return;
  removeAttachment(port, chat, upload.id).catch((error: unknown) =>
    console.warn('[outbox] a removed file stays with its chat', error),
  );
}

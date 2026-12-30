import { uploadAttachments } from '@/lib/api/attachments';
import { change, getRecord } from '../outbox/outbox';
import type { OutboxRecord } from '../outbox/record';
import type { ChatActionHost } from './chat-actions';
import { chatAwaitsPhoneUpload, phoneUploadIds } from './phone-uploads';
import { assertLive } from './send-attempt';

/** Uploads its files once: every later attempt names the ids recorded here. */
export async function uploadOnce(
  host: ChatActionHost,
  { id, token, chat }: OutboxRecord,
  live: () => boolean,
): Promise<void> {
  const sent = chatAwaitsPhoneUpload(chat) ? await phoneUploadIds(chat, id, live) : undefined;
  assertLive(live);
  const { attachments = [], attachmentIds: known } = getRecord(id)?.message ?? {};
  if (attachments.length === 0 || known?.length) return;
  const attachmentIds = sent ?? (await uploadAttachments(host.getPort(), chat, [...attachments]));
  if (attachmentIds.length !== attachments.length) throw new Error('Couldn’t upload all the files.');
  change(
    id,
    ['sending'],
    ({ message }) => ({
      message: message && { ...message, attachmentIds },
      fileNames: attachments.map((file) => file.name),
    }),
    token,
    false,
    true,
  );
  host.dispatch({ type: 'local.message.uploaded', clientId: id, attachmentIds });
}

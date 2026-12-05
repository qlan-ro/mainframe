import { getQueuedAttachment } from '../../../lib/api';
import type { SelectedImage } from '../Composer';

export interface QueuedDraft {
  text: string;
  images: SelectedImage[];
}

export async function copyQueuedDraft(chatId: string, text: string, ids: string[]) {
  const files = await Promise.all(
    ids.map(async (id) => {
      const attachment = await getQueuedAttachment(chatId, id).catch(() => null);
      if (typeof attachment?.data !== 'string' || !attachment.mediaType) return attachment?.name || id;
      const { data, mediaType, name } = attachment;
      return { base64: data, mediaType, name, uri: `data:${mediaType};base64,${data}` };
    }),
  );
  return {
    text,
    images: files.filter((file) => typeof file !== 'string'),
    failed: files.filter((file) => typeof file === 'string'),
  };
}

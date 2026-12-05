import type { createHttpClient } from './http';

export interface UploadAttachmentItem {
  name: string;
  mediaType: string;
  data: string; // base64 (no data: prefix)
  sizeBytes?: number;
  kind?: 'image' | 'file';
  originalPath?: string;
}
export interface LoadedAttachment {
  name: string;
  mediaType: string;
  sizeBytes: number;
  kind: 'image' | 'file';
  data: string; // base64 (no data: prefix)
  originalPath?: string;
}

export function createAttachmentsApi(http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>) {
  /**
   * Composer attachment upload. Files are uploaded to the daemon's attachment
   * store (POST /api/chats/:id/attachments) which returns stable ids; the prompt
   * then references those ids (`PromptSendMeta.attachmentIds`), not the bytes.
   */

  interface SavedAttachment {
    id: string;
    name: string;
    mediaType: string;
  }

  /** Upload pending attachments, returning their daemon-assigned ids (upload order). */
  async function uploadAttachments(
    port: number,
    chatId: string,
    attachments: UploadAttachmentItem[],
  ): Promise<string[]> {
    const { attachments: saved } = await http.request<{ attachments: SavedAttachment[] }>(
      'POST',
      `${http.apiBase(port)}/api/chats/${chatId}/attachments`,
      { attachments },
    );
    return saved.map((a) => a.id);
  }

  /** Fetch a single stored attachment's bytes — GET /api/chats/:id/attachments/:attachmentId. */
  const getAttachment = (port: number, chatId: string, attachmentId: string): Promise<LoadedAttachment> =>
    http.request<LoadedAttachment>(
      'GET',
      `${http.apiBase(port)}/api/chats/${encodeURIComponent(chatId)}/attachments/${encodeURIComponent(attachmentId)}`,
    );

  return { uploadAttachments, getAttachment };
}

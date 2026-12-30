import type { createHttpClient } from './http';

export interface UploadAttachmentItem {
  name: string;
  mediaType: string;
  data: string; // base64 (no data: prefix)
  sizeBytes?: number;
  kind?: 'image' | 'file';
  originalPath?: string;
}
export interface UploadedAttachment {
  id: string;
  name: string;
  mediaType: string;
  kind: 'image' | 'file';
  sizeBytes: number;
}

export interface LoadedAttachment {
  name: string;
  mediaType: string;
  sizeBytes: number;
  kind: 'image' | 'file';
  data: string; // base64 (no data: prefix)
  originalPath?: string;
}

export const attachmentsPath = (chatId: string) => `/api/chats/${encodeURIComponent(chatId)}/attachments`;

export function createAttachmentsApi(
  http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request' | 'requestEmpty'>,
) {
  /**
   * Composer attachment upload. Files are uploaded to the daemon's attachment
   * store (POST /api/chats/:id/attachments) which returns stable ids; the prompt
   * then references those ids (`PromptSendMeta.attachmentIds`), not the bytes.
   */

  async function saveAttachments(port: number, chatId: string, attachments: UploadAttachmentItem[]) {
    const result = await http.request<{ attachments: UploadedAttachment[] }>(
      'POST',
      `${http.apiBase(port)}${attachmentsPath(chatId)}`,
      { attachments },
    );
    return result.attachments;
  }

  async function uploadAttachments(port: number, chatId: string, attachments: UploadAttachmentItem[]) {
    return (await saveAttachments(port, chatId, attachments)).map((attachment) => attachment.id);
  }

  /** Fetch a single stored attachment's bytes — GET /api/chats/:id/attachments/:attachmentId. */
  const getAttachment = (port: number, chatId: string, attachmentId: string): Promise<LoadedAttachment> =>
    http.request<LoadedAttachment>(
      'GET',
      `${http.apiBase(port)}${attachmentsPath(chatId)}/${encodeURIComponent(attachmentId)}`,
    );

  /** For a file taken out of the message box. The daemon keeps one that a message took, and answers 409. */
  const removeAttachment = (port: number, chatId: string, attachmentId: string): Promise<void> =>
    http.requestEmpty('DELETE', `${http.apiBase(port)}${attachmentsPath(chatId)}/${encodeURIComponent(attachmentId)}`);

  return { saveAttachments, uploadAttachments, getAttachment, removeAttachment };
}

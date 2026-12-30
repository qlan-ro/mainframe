import type { createHttpClient } from './http';
import type { ClientAbortSignal } from './http-port';

/** Every document a preview frame loads from the daemon is under this path. */
export const PREVIEW_DOCUMENTS = '/api/html-preview-document/';

export function createHtmlPreviewsApi(http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>) {
  const previewUrl = (chatId: string, previewId: string, toolCallId: string) =>
    `${http.apiBase()}/api/chats/${encodeURIComponent(chatId)}/html-previews/${encodeURIComponent(previewId)}` +
    `?toolCallId=${encodeURIComponent(toolCallId)}`;

  /** The page as the agent wrote it. */
  async function getHtmlPreview(chatId: string, previewId: string, toolCallId: string): Promise<string> {
    const { html } = await http.request<{ html: string }>('GET', previewUrl(chatId, previewId, toolCallId));
    return html;
  }

  async function getHtmlPreviewUrl(
    chatId: string,
    previewId: string,
    toolCallId: string,
    signal?: ClientAbortSignal,
  ): Promise<string> {
    const url = previewUrl(chatId, previewId, toolCallId);
    const { ticket } = await http.request<{ ticket: string }>('POST', url, undefined, signal);
    const document = `${http.apiBase()}${PREVIEW_DOCUMENTS}${encodeURIComponent(previewId)}`;
    return `${document}?ticket=${encodeURIComponent(ticket)}`;
  }

  return { getHtmlPreview, getHtmlPreviewUrl };
}

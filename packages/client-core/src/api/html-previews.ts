import type { createHttpClient } from './http';
import type { ClientAbortSignal } from './http-port';

/** Every document a preview frame loads from the daemon is under this path. */
export const PREVIEW_DOCUMENTS = '/api/html-preview-document/';

export function createHtmlPreviewsApi(http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>) {
  async function getHtmlPreviewUrl(
    chatId: string,
    previewId: string,
    toolCallId: string,
    signal?: ClientAbortSignal,
  ): Promise<string> {
    const base = http.apiBase();
    const id = encodeURIComponent(previewId);
    const path = `/api/chats/${encodeURIComponent(chatId)}/html-previews/${id}`;
    const query = `?toolCallId=${encodeURIComponent(toolCallId)}`;
    const { ticket } = await http.request<{ ticket: string }>('POST', `${base}${path}${query}`, undefined, signal);
    return `${base}${PREVIEW_DOCUMENTS}${id}?ticket=${encodeURIComponent(ticket)}`;
  }

  return { getHtmlPreviewUrl };
}

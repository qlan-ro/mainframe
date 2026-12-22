import { HtmlPreviewStatusSchema, type HtmlPreviewStatus } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';
import type { ClientAbortSignal } from './http-port';

/** Every document a preview frame loads from the daemon is under this path. */
export const PREVIEW_DOCUMENTS = '/api/html-preview-document/';

export function createHtmlPreviewsApi(http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>) {
  const previews = (chatId: string) => `${http.apiBase()}/api/chats/${encodeURIComponent(chatId)}/html-previews`;
  const documentUrl = (name: string, ticket: string) =>
    `${http.apiBase()}${PREVIEW_DOCUMENTS}${name}?ticket=${encodeURIComponent(ticket)}`;

  async function getHtmlPreviewUrl(
    chatId: string,
    previewId: string,
    toolCallId: string,
    signal?: ClientAbortSignal,
  ): Promise<string> {
    const id = encodeURIComponent(previewId);
    const path = `${previews(chatId)}/${id}?toolCallId=${encodeURIComponent(toolCallId)}`;
    const { ticket } = await http.request<{ ticket: string }>('POST', path, undefined, signal);
    return documentUrl(id, ticket);
  }

  async function getHtmlPreviewStatus(chatId: string, signal?: ClientAbortSignal): Promise<HtmlPreviewStatus> {
    return HtmlPreviewStatusSchema.parse(await http.request<unknown>('GET', previews(chatId), undefined, signal));
  }

  /** The document `toolCallId` is writing, as a page that keeps loading until it is written. */
  async function getLiveHtmlUrl(chatId: string, toolCallId: string, signal?: ClientAbortSignal): Promise<string> {
    const path = `${previews(chatId)}/live/${encodeURIComponent(toolCallId)}`;
    const { ticket } = await http.request<{ ticket: string }>('POST', path, undefined, signal);
    return documentUrl('live', ticket);
  }

  return { getHtmlPreviewUrl, getHtmlPreviewStatus, getLiveHtmlUrl };
}

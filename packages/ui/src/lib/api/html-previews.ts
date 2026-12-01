import type { HtmlPreview } from '@qlan-ro/mainframe-types';
import { apiBase, request } from './http';

/**
 * The document an agent in `chatId` published with `html_render`. A reference
 * that chat did not publish, or one deleted with its chat, fails with 404.
 */
export async function getHtmlPreview(chatId: string, previewId: string, signal?: AbortSignal): Promise<HtmlPreview> {
  const path = `/api/chats/${encodeURIComponent(chatId)}/html-previews/${encodeURIComponent(previewId)}`;
  return request<HtmlPreview>('GET', `${apiBase()}${path}`, undefined, signal);
}

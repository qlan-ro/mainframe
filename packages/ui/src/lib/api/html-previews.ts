import type { HtmlPreview } from '@qlan-ro/mainframe-types';
import { apiBase, request } from './http';

/**
 * The document the `html_render` call `toolCallId` in `chatId` published. A
 * reference another chat or another call published, or one deleted with its
 * chat, fails with 404.
 */
export async function getHtmlPreview(
  chatId: string,
  previewId: string,
  toolCallId: string,
  signal?: AbortSignal,
): Promise<HtmlPreview> {
  const path = `/api/chats/${encodeURIComponent(chatId)}/html-previews/${encodeURIComponent(previewId)}`;
  const query = `?toolCallId=${encodeURIComponent(toolCallId)}`;
  return request<HtmlPreview>('GET', `${apiBase()}${path}${query}`, undefined, signal);
}

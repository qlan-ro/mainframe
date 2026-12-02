import { apiBase, request } from './http';

export async function getHtmlPreviewUrl(
  chatId: string,
  previewId: string,
  toolCallId: string,
  signal?: AbortSignal,
): Promise<string> {
  const base = apiBase();
  const id = encodeURIComponent(previewId);
  const path = `/api/chats/${encodeURIComponent(chatId)}/html-previews/${id}`;
  const query = `?toolCallId=${encodeURIComponent(toolCallId)}`;
  const { ticket } = await request<{ ticket: string }>('POST', `${base}${path}${query}`, undefined, signal);
  return `${base}/api/html-preview-document/${id}?ticket=${encodeURIComponent(ticket)}`;
}

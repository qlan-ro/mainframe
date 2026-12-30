import { createHtmlPreviewsApi } from '@qlan-ro/mainframe-client-core/api/html-previews';
import * as http from './http';

export const {
  getHtmlPreview,
  getHtmlPreviewUrl,
}: {
  getHtmlPreview(chatId: string, previewId: string, toolCallId: string): Promise<string>;
  getHtmlPreviewUrl(chatId: string, previewId: string, toolCallId: string, signal?: AbortSignal): Promise<string>;
} = createHtmlPreviewsApi(http);

/** The page as a file of its own: a fragment gets the encoding the chat's frame gives it. */
export async function readHtmlPreview(chatId: string, previewId: string, toolCallId: string): Promise<string> {
  const html = await getHtmlPreview(chatId, previewId, toolCallId);
  return /<meta[^>]+charset/i.test(html) ? html : `<!doctype html><meta charset="utf-8">\n${html}`;
}

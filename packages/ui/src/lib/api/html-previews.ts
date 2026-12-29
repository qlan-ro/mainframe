import { createHtmlPreviewsApi } from '@qlan-ro/mainframe-client-core/api/html-previews';
import * as http from './http';

export const {
  getHtmlPreviewUrl,
}: {
  getHtmlPreviewUrl(chatId: string, previewId: string, toolCallId: string, signal?: AbortSignal): Promise<string>;
} = createHtmlPreviewsApi(http);

/** The page itself, out of the document that carries it into a frame. */
export async function readHtmlPreview(chatId: string, previewId: string, toolCallId: string): Promise<string> {
  const url = await getHtmlPreviewUrl(chatId, previewId, toolCallId);
  const response = await fetch(url, { cache: 'no-store', referrerPolicy: 'no-referrer' });
  const carried = response.ok && /const page = ("[^\n]*");\n/.exec(await response.text())?.[1];
  if (!carried) throw new Error('The worker didn’t send the page.');
  // The first script only tells the chat how high the page is.
  return (JSON.parse(carried) as string).replace(/<script>[\s\S]*?<\/script>\n?/, '');
}

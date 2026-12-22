import { createHtmlPreviewsApi } from '@qlan-ro/mainframe-client-core/api/html-previews';
import * as http from './http';

export const {
  getHtmlPreviewUrl,
}: {
  getHtmlPreviewUrl(chatId: string, previewId: string, toolCallId: string, signal?: AbortSignal): Promise<string>;
} = createHtmlPreviewsApi(http);

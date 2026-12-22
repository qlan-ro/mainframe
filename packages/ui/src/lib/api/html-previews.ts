import { createHtmlPreviewsApi } from '@qlan-ro/mainframe-client-core/api/html-previews';
import type { HtmlPreviewStatus } from '@qlan-ro/mainframe-types';
import * as http from './http';

export const {
  getHtmlPreviewUrl,
  getHtmlPreviewStatus,
  getLiveHtmlUrl,
}: {
  getHtmlPreviewUrl(chatId: string, previewId: string, toolCallId: string, signal?: AbortSignal): Promise<string>;
  getHtmlPreviewStatus(chatId: string, signal?: AbortSignal): Promise<HtmlPreviewStatus>;
  getLiveHtmlUrl(chatId: string, toolCallId: string, signal?: AbortSignal): Promise<string>;
} = createHtmlPreviewsApi(http);

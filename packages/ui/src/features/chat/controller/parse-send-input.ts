import type { AppendMessage } from '@assistant-ui/react';
import { toUploadItems } from '../composer/attachment-adapter';
import type { UploadAttachmentItem } from '../../../lib/api/attachments';

/** Parsed optimistic-send input: trimmed text + the daemon upload payload. */
export interface SendInput {
  text: string;
  uploadItems: UploadAttachmentItem[];
}

/**
 * Extract the trimmed text + upload items from an aui AppendMessage. Returns
 * null for a non-user message or an empty send (no text and no attachments), so
 * the controller can early-return without dispatching anything.
 */
export function parseSendInput(message: AppendMessage): SendInput | null {
  if (message.role !== 'user') return null;
  const textPart = message.content.find((p) => p.type === 'text');
  const text = textPart?.type === 'text' ? textPart.text.trim() : '';
  const uploadItems = toUploadItems(message.attachments);
  if (!text && uploadItems.length === 0) return null;
  return { text, uploadItems };
}

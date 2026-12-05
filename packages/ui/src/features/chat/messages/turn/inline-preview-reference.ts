import { publishedPreview } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-values';
import type { ToolPart } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';

export function inlinePreviewReference(part: ToolPart, status: string) {
  return status === 'success' && typeof IntersectionObserver !== 'undefined' && typeof HTMLIFrameElement !== 'undefined'
    ? publishedPreview(part)
    : null;
}

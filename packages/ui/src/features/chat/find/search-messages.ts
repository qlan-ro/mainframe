import type { FindMatch } from './find-in-chat-store';
import { TextHits } from './text-hits';

/**
 * Search the visible chat messages for query matches.
 * Walks [data-mf-chat-thread] → [data-message-id] → [data-text-part] and emits
 * a FindMatch per case-insensitive substring hit (flat char offsets within each
 * part's textContent). Searches text parts in the supplied viewport.
 */
export function searchMessages(query: string, threadEl = document.querySelector('[data-mf-chat-thread]')): FindMatch[] {
  if (!query) return [];

  const matches: FindMatch[] = [];

  if (!threadEl) return [];

  const messageEls = threadEl.querySelectorAll('[data-message-id]');
  messageEls.forEach((msgEl) => {
    const messageId = msgEl.getAttribute('data-message-id') ?? '';
    const textEls = msgEl.querySelectorAll('[data-text-part]');
    textEls.forEach((textEl, partIndex) => {
      const hits = new TextHits(textEl.textContent ?? '', query);
      for (let index = 0; index < hits.count(); index++) {
        const { start, end } = hits.at(index)!;
        matches.push({ messageId, partIndex, charStart: start, charEnd: end });
      }
    });
  });

  return matches;
}

/**
 * Convert flat character offsets within an element's textContent into a Range
 * spanning the underlying text nodes (markdown splits text across nested nodes).
 */
export function rangeFromOffsets(root: Element, start: number, end: number): Range | null {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let pos = 0;
  let startNode: Text | null = null;
  let startOffset = 0;
  let endNode: Text | null = null;
  let endOffset = 0;
  let node = walker.nextNode() as Text | null;
  while (node) {
    const len = node.data.length;
    if (!startNode && pos + len > start) {
      startNode = node;
      startOffset = start - pos;
    }
    if (startNode && pos + len >= end) {
      endNode = node;
      endOffset = end - pos;
      break;
    }
    pos += len;
    node = walker.nextNode() as Text | null;
  }
  if (!startNode || !endNode) return null;
  const range = document.createRange();
  range.setStart(startNode, startOffset);
  range.setEnd(endNode, endOffset);
  return range;
}

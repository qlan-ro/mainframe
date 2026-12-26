/** What the result list says for a match: the words around it, from the page when it draws them. */
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import type { FindMatch } from './find-in-chat-store';

const BEFORE = 40;
const LENGTH = 160;
const BLOCK = 'p,li,h1,h2,h3,h4,h5,h6,pre,blockquote,td,th,div';

export interface MatchPreview {
  author: string;
  time?: string | null;
  before: string;
  hit: string;
  after: string;
}

/** The element's text with a space between its blocks, which `textContent` runs together, and where `offset` lands. */
function spacedText(root: Element, offset: number) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let text = '';
  let at = 0;
  let read = 0;
  let block: Element | null | undefined;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const { data, parentElement } = node as Text;
    const own = parentElement?.closest(BLOCK);
    if (block && own !== block && text && !/\s$/.test(text)) text += ' ';
    block = own;
    if (offset >= read) at = text.length + offset - read;
    read += data.length;
    text += data;
  }
  return { text, at };
}

function cut(text: string, at: number, length: number) {
  const from = at > BEFORE ? text.indexOf(' ', at - BEFORE) + 1 : 0;
  const start = from > 0 && from <= at ? from : Math.max(0, at - BEFORE);
  const flat = (part: string) => part.replace(/\s+/g, ' ');
  return {
    before: (start > 0 ? '…' : '') + flat(text.slice(start, at)).trimStart(),
    hit: flat(text.slice(at, at + length)),
    after: flat(text.slice(at + length, start + LENGTH)),
  };
}

function drawnParts(message: HTMLElement, match: FindMatch): HTMLElement[] {
  const parts = [...message.querySelectorAll<HTMLElement>('[data-text-part]')];
  if (!match.itemId) return parts.slice(match.partIndex, match.partIndex + 1);
  if (message.dataset.testid === 'chat-user-message') return parts;
  return parts.filter(
    (part) => part.closest<HTMLElement>('[data-search-item-id]')?.dataset.searchItemId === match.itemId,
  );
}

function drawnMatch(message: HTMLElement, match: FindMatch, query: string) {
  const needle = query.toLowerCase();
  let remaining = match.occurrence ?? 0;
  for (const part of drawnParts(message, match)) {
    const lower = (part.textContent ?? '').toLowerCase();
    let at = match.itemId ? lower.indexOf(needle) : match.charStart;
    while (at >= 0 && remaining > 0) {
      remaining--;
      at = lower.indexOf(needle, at + 1);
    }
    if (at < 0) continue;
    const spaced = spacedText(part, at);
    return cut(spaced.text, spaced.at, query.length);
  }
  return undefined;
}

/** The words around a match in a loaded message, for one whose turn is folded. */
export function loadedSnippet(messages: readonly TranscriptMessage[], messageId: string, query: string) {
  const message = messages.find(({ id }) => id === messageId);
  for (const part of message?.content ?? []) {
    if (part.type !== 'text' || !part.text.toLowerCase().includes(query.toLowerCase())) continue;
    const { before, hit, after } = cut(part.text, part.text.toLowerCase().indexOf(query.toLowerCase()), query.length);
    return before + hit + after;
  }
  return undefined;
}

export function matchPreview(match: FindMatch, query: string, root: Element | null): MatchPreview {
  const message = root?.querySelector<HTMLElement>('[data-message-id="' + CSS.escape(match.messageId) + '"]');
  const author = message?.dataset.testid === 'chat-user-message' ? 'You' : message ? 'Agent' : 'Earlier message';
  const time = message?.querySelector('time')?.textContent;
  const drawn = message && drawnMatch(message, match, query);
  if (drawn) return { author, time, ...drawn };
  const text = match.snippet ?? query;
  const at = text.toLowerCase().indexOf(query.toLowerCase());
  if (at < 0) return { author, time, before: text, hit: '', after: '' };
  return {
    author,
    time,
    before: text.slice(0, at),
    hit: text.slice(at, at + query.length),
    after: text.slice(at + query.length),
  };
}

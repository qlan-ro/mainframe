/** What the result list says for a match: the words around it, from the page when it draws them. */
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { searchItemId } from '@qlan-ro/mainframe-client-core/transcript/find/search-item';
import type { FindMatch } from './find-in-chat-store';
import { hitAcross, TextHits } from './text-hits';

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

/** The element's text with a space between its blocks, which `textContent` runs together, and where an offset lands. */
function spacedText(root: Element) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const pieces: string[] = [];
  const starts: { read: number; at: number }[] = [];
  let size = 0;
  let read = 0;
  let last = '';
  let block: Element | null | undefined;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const { data, parentElement } = node as Text;
    if (!data) continue;
    const own = parentElement?.closest(BLOCK);
    if (block && own !== block && !/\s$/.test(last)) size += pieces.push(' ') && 1;
    block = own;
    starts.push({ read, at: size });
    pieces.push(data);
    size += data.length;
    read += data.length;
    last = data;
  }
  const place = (offset: number) => {
    const start = starts.filter((entry) => entry.read <= offset).pop();
    return start ? start.at + offset - start.read : 0;
  };
  return { text: pieces.join(''), place };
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

type Loaded = readonly TranscriptMessage[];

/** The texts of the match's item in a loaded message, as they were written. */
function writtenTexts(message: TranscriptMessage | undefined, match: FindMatch): string[] {
  const parts = message?.content.filter((part) => part.type === 'text') ?? [];
  const own = parts.filter((part) => searchItemId(part) === match.itemId);
  return (own.length > 0 ? own : parts).map((part) => part.text);
}

/** Says what each asked-for match is, reading every text once however many of its matches are asked for. */
export function matchPreviews(query: string, root: Element | null, loaded: Loaded) {
  const drawn = memo((match: FindMatch) => {
    const message = messageIn(root, match);
    const parts = message ? drawnParts(message, match) : [];
    return parts.map((part) => ({
      hits: new TextHits(part.textContent ?? '', query),
      spaced: once(() => spacedText(part)),
    }));
  });
  const written = memo((match: FindMatch) => {
    const message = loaded.find(({ id }) => id === match.messageId);
    return writtenTexts(message, match).map((text) => ({ hits: new TextHits(text, query) }));
  });

  const around = (match: FindMatch) => {
    const index = match.occurrence ?? 0;
    const shown = hitAcross(drawn(match), index);
    if (shown && !match.itemId) return cutSpaced(shown.spaced(), match.charStart, query);
    if (shown) return cutSpaced(shown.spaced(), shown.at, query);
    if (match.snippet !== undefined) return snippetParts(match.snippet, query);
    const folded = hitAcross(written(match), index);
    return folded ? cut(folded.hits.text, folded.at, query.length) : snippetParts(query, query);
  };
  return (match: FindMatch): MatchPreview => {
    const message = messageIn(root, match);
    const author = message?.dataset.testid === 'chat-user-message' ? 'You' : message ? 'Agent' : 'Earlier message';
    return { author, time: message?.querySelector('time')?.textContent, ...around(match) };
  };
}

const messageIn = (root: Element | null, { messageId }: FindMatch) =>
  root?.querySelector<HTMLElement>('[data-message-id="' + CSS.escape(messageId) + '"]');

const cutSpaced = ({ text, place }: ReturnType<typeof spacedText>, at: number, query: string) =>
  cut(text, place(at), query.length);

function snippetParts(text: string, query: string) {
  const at = text.toLowerCase().indexOf(query.toLowerCase());
  if (at < 0) return { before: text, hit: '', after: '' };
  return { before: text.slice(0, at), hit: text.slice(at, at + query.length), after: text.slice(at + query.length) };
}

function once<T>(make: () => T): () => T {
  let made: T | undefined;
  return () => (made ??= make());
}

/** One result per item: its matches share a text. */
function memo<T>(make: (match: FindMatch) => T): (match: FindMatch) => T {
  const made = new Map<string, T>();
  return (match) => {
    const key = `${match.messageId}\0${match.itemId ?? match.partIndex}`;
    if (!made.has(key)) made.set(key, make(match));
    return made.get(key)!;
  };
}

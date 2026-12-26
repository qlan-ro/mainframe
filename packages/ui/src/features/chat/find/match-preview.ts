/** What the result list says for a match: the words around it, from the page when it draws them. */
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { searchItemId } from '@qlan-ro/mainframe-client-core/transcript/find/search-item';
import { formatClock } from '@/lib/format-clock';
import type { FindMatch } from './find-in-chat-store';
import { hitAcross, type Span, TextHits } from './text-hits';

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

function cut(text: string, { start: at, end }: Span) {
  const from = at > BEFORE ? text.indexOf(' ', at - BEFORE) + 1 : 0;
  const start = from > 0 && from <= at ? from : Math.max(0, at - BEFORE);
  const flat = (part: string) => part.replace(/\s+/g, ' ');
  return {
    before: (start > 0 ? '…' : '') + flat(text.slice(start, at)).trimStart(),
    hit: flat(text.slice(at, end)),
    after: flat(text.slice(end, start + LENGTH)),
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
    if (shown && !match.itemId) return cutSpaced(shown.spaced(), { start: match.charStart, end: match.charEnd });
    if (shown) return cutSpaced(shown.spaced(), shown.at);
    if (match.snippet !== undefined) return snippetParts(match.snippet, query, match.snippetAt);
    const folded = hitAcross(written(match), index);
    return folded ? cut(folded.hits.text, folded.at) : snippetParts(query, query);
  };
  return (match: FindMatch): MatchPreview => {
    const said = match.role ? { role: match.role, time: clock(match.timestamp) } : drawnSaid(messageIn(root, match));
    return { author: said.role === 'user' ? 'You' : 'Agent', time: said.time, ...around(match) };
  };
}

function clock(timestamp: string | undefined): string | undefined {
  const at = Date.parse(timestamp ?? '');
  return Number.isNaN(at) ? undefined : formatClock(at);
}

/** For the in-page find, whose matches are all drawn. */
function drawnSaid(message: HTMLElement | null | undefined) {
  const role = message?.dataset.testid === 'chat-user-message' ? 'user' : 'assistant';
  return { role, time: message?.querySelector('time')?.textContent };
}

const messageIn = (root: Element | null, { messageId }: FindMatch) =>
  root?.querySelector<HTMLElement>('[data-message-id="' + CSS.escape(messageId) + '"]');

function cutSpaced({ text, place }: ReturnType<typeof spacedText>, { start, end }: Span) {
  const at = place(start);
  return cut(text, { start: at, end: at + end - start });
}

/** `at`: where the row's own match starts, when the words hold several and the daemon says which. */
function snippetParts(text: string, query: string, at = 0) {
  const hits = new TextHits(text, query);
  let index = 0;
  while ((hits.at(index)?.start ?? at) < at) index++;
  const hit = hits.at(index) ?? hits.at(0);
  if (!hit) return { before: text, hit: '', after: '' };
  return { before: text.slice(0, hit.start), hit: text.slice(hit.start, hit.end), after: text.slice(hit.end) };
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

/** What the result list says for a match: the words around it, from the page when it draws them. */
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { searchItemId } from '@qlan-ro/mainframe-client-core/transcript/find/search-item';
import { formatClock } from '@/lib/format-clock';
import type { FindMatch } from './find-in-chat-store';
import { hitAcross, type Span, TextHits } from './text-hits';

const BEFORE = 80;
const LENGTH = 160;
const CELLS = ', ';
const BLOCK = 'p,li,h1,h2,h3,h4,h5,h6,pre,blockquote,tr,div,[data-slot="code-block-line"]';

export interface MatchPreview {
  author: string;
  time?: string | null;
  before: string;
  hit: string;
  after: string;
  /** It is in a block of code. */
  code?: boolean;
}

/** The element's text with its blocks and table cells apart, which `textContent` runs together, and where an offset lands. */
function spacedText(root: Element) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const pieces: string[] = [];
  const starts: { read: number; at: number }[] = [];
  let size = 0;
  let read = 0;
  let last = '';
  let block: Element | null | undefined;
  let cell: Element | null | undefined;
  const blocks: { at: number; code: boolean }[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const { data, parentElement } = node as Text;
    if (!data) continue;
    const own = parentElement?.closest(BLOCK);
    const ownCell = parentElement?.closest('td,th');
    if (own !== block) {
      if (block && !/\s$/.test(last)) size += pieces.push(' ') && 1;
      blocks.push({ at: size, code: !!parentElement?.closest('pre') });
    } else if (ownCell !== cell) {
      pieces.push(CELLS);
      size += CELLS.length;
    }
    block = own;
    cell = ownCell;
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
  return { text: pieces.join(''), place, blocks };
}

/** Where the sentence of `at` begins, or a word near it when that is too far back. */
function sentenceStart(text: string, line: number, at: number): number {
  const near = text.slice(line, at);
  const sentence = [...near.matchAll(/[.!?]\s+/g)].pop();
  const from = sentence ? line + sentence.index + sentence[0].length : line;
  if (at - from <= BEFORE) return from;
  const word = text.indexOf(' ', at - BEFORE / 2) + 1;
  return word > 0 && word <= at ? word : at - BEFORE / 2;
}

/** Where a paragraph, list item, heading or table row starts; any other line break in prose only wraps it. */
const NEW_LINE = /\n(?=\s*(?:\n|[-*+#>|]\s?|\d+[.)]\s))|\n\s*\n/g;

/** Written text, not drawn: an opening fence before it has no closing one yet. */
const inFence = (text: string, at: number) => (text.slice(0, at).match(/^```/gm)?.length ?? 0) % 2 === 1;

function cut(text: string, { start: at, end }: Span, code = inFence(text, at)) {
  const breaks = [...text.matchAll(code ? /\n/g : NEW_LINE)];
  const before = breaks.filter((found) => found.index + found[0].length <= at).pop();
  const line = before ? before.index + before[0].length : 0;
  const start = at - line > BEFORE ? sentenceStart(text, line, at) : line;
  const next = breaks.find((found) => found.index >= end)?.index ?? text.length;
  const flat = (part: string) => part.replace(/\s+/g, ' ');
  return {
    before:
      (start > line && !/[.!?]\s*$/.test(text.slice(line, start)) ? '…' : '') + flat(text.slice(start, at)).trimStart(),
    hit: flat(text.slice(at, end)),
    after: flat(text.slice(end, Math.min(next, Math.max(end, start + LENGTH)))),
    code,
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
export function matchPreviews(query: string, root: Element | null, loaded: Loaded, agent = 'Agent') {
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
    return { author: said.role === 'user' ? 'You' : agent, time: said.time, ...around(match) };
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

function cutSpaced({ text, place, blocks }: ReturnType<typeof spacedText>, { start, end }: Span) {
  const at = place(start);
  const index = blocks.filter((block) => block.at <= at).length - 1;
  const { at: from, code } = blocks[index] ?? { at: 0, code: false };
  const block = text.slice(from, blocks[index + 1]?.at);
  return cut(block, { start: at - from, end: at - from + end - start }, code);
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

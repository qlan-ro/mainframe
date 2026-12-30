import type { FindMatch } from './find-in-chat-store';
import { hitFinder } from './hits-in-sight';
import { hitAcross, rangeAt, TextHits } from './text-hits';

export function messageElement(chatId: string, messageId: string): HTMLElement | undefined {
  const viewport = [...document.querySelectorAll<HTMLElement>('[data-mf-chat-thread]')].find(
    (el) => el.dataset.mfChatId === chatId,
  );
  return [...(viewport?.querySelectorAll<HTMLElement>('[data-message-id]') ?? [])].find(
    (el) => el.dataset.messageId === messageId,
  );
}

/** Every message the chat draws, by its id. */
export function drawnMessages(chatId: string): Map<string | undefined, HTMLElement> {
  const viewport = [...document.querySelectorAll<HTMLElement>('[data-mf-chat-thread]')].find(
    (el) => el.dataset.mfChatId === chatId,
  );
  const drawn = [...(viewport?.querySelectorAll<HTMLElement>('[data-message-id]') ?? [])].reverse();
  return new Map(drawn.map((el) => [el.dataset.messageId, el]));
}

export function waitForMessage(chatId: string, messageId: string): Promise<HTMLElement | undefined> {
  const existing = messageElement(chatId, messageId);
  if (existing) return Promise.resolve(existing);
  return new Promise((resolve) => {
    const finish = (element?: HTMLElement) => {
      observer.disconnect();
      clearTimeout(timeout);
      resolve(element);
    };
    const observer = new MutationObserver(() => {
      const element = messageElement(chatId, messageId);
      if (element) finish(element);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    const timeout = setTimeout(() => finish(), 10_000);
  });
}

function shownRow(absorbed: HTMLElement): HTMLElement | undefined {
  const viewport = absorbed.closest('[data-mf-chat-thread]');
  return [...(viewport?.querySelectorAll<HTMLElement>('[data-find-row]') ?? [])].find(
    (row) => row.dataset.findRow === absorbed.dataset.messageId,
  );
}

/** The element that draws the message: its own, or the opened row of the one that stands for it. */
function drawnMessage(chatId: string, messageId: string): HTMLElement | undefined {
  const own = messageElement(chatId, messageId);
  return own?.dataset.absorbedBy ? shownRow(own) : own;
}

const hitsOf = (part: HTMLElement, query: string) => ({ part, hits: new TextHits(part.textContent ?? '', query) });

/** The matches a message draws of the match's own item. */
function drawnHits(message: HTMLElement, query: string, match: FindMatch) {
  const all = [...message.querySelectorAll<HTMLElement>('[data-text-part]')];
  // The row that stands for a message holds that message's text alone, under the row's own item.
  const parts =
    message.dataset.testid === 'chat-user-message' || message.dataset.findRow === match.messageId
      ? all
      : all.filter((part) => part.closest<HTMLElement>('[data-search-item-id]')?.dataset.searchItemId === match.itemId);
  const texts = parts.map((part) => hitsOf(part, query));
  const count = texts.reduce((sum, { hits }) => sum + hits.count(), 0);
  const range = (index: number): Range | undefined => {
    const hit = index < 0 ? undefined : hitAcross(texts, index);
    return hit && rangeAt(hit.part, hit.at);
  };
  return { count, range };
}

/** Where the match's own text is drawn; undefined when the message does not draw every match of its item. */
function matchRange(message: HTMLElement, query: string, match: FindMatch, itemHits: number): Range | undefined {
  const { count, range } = drawnHits(message, query, match);
  return count === itemHits ? range(match.occurrence ?? -1) : undefined;
}

/** The match's text, else the drawn match nearest to it: a link's address is counted but not drawn. */
function nearestRange(message: HTMLElement, query: string, match: FindMatch): Range | undefined {
  const { count, range } = drawnHits(message, query, match);
  return range(Math.min(match.occurrence ?? 0, count - 1));
}

/** The part of the transcript its footer leaves in sight. */
function visibleArea(viewport: HTMLElement) {
  const { top, bottom } = viewport.getBoundingClientRect();
  return { top, bottom: bottom - (viewport.querySelector<HTMLElement>('[data-chat-footer]')?.offsetHeight ?? 0) };
}

/** Whether the match is on screen: its text, else the message that draws it (a folded turn does not). */
export function matchInSight(chatId: string, query: string, match: FindMatch, itemHits: number): boolean {
  const message = drawnMessage(chatId, match.messageId);
  const viewport = message?.closest<HTMLElement>('[data-mf-chat-thread]');
  if (!message || !viewport) return false;
  if (!message.textContent?.toLowerCase().includes(query.toLowerCase())) return false;
  const range = matchRange(message, query, match, itemHits);
  const box = (range ?? message).getBoundingClientRect();
  const { top, bottom } = visibleArea(viewport);
  // Text cut off behind Read more still has a place on screen.
  const cut = range?.startContainer.parentElement?.closest('[data-clamp]')?.getBoundingClientRect().bottom ?? bottom;
  return box.bottom > top && box.top < Math.min(bottom, cut);
}

/** Centres the match's own text, since its message can be taller than the screen. A Range has no `scrollIntoView`. */
export function scrollToMatch(message: HTMLElement, query: string, match: FindMatch): void {
  const viewport = message.closest<HTMLElement>('[data-mf-chat-thread]');
  const text = nearestRange(message, query, match)?.getBoundingClientRect();
  if (!viewport || !text?.height) return message.scrollIntoView({ block: 'center' });
  const { top, bottom } = visibleArea(viewport);
  viewport.scrollTop += (text.top + text.bottom - top - bottom) / 2;
}

export function paintDaemonMatch(chatId: string, query: string, match: FindMatch | undefined): () => void {
  const message = match && drawnMessage(chatId, match.messageId);
  if (!message || !match?.itemId || match.occurrence === undefined) return () => undefined;
  const active = nearestRange(message, query, match);
  const outline = message.style.outline;
  if (active && typeof CSS !== 'undefined' && 'highlights' in CSS) return paintRanges('mf-find-active', [active]);
  else message.style.outline = '2px solid var(--primary)';
  return () => {
    message.style.outline = outline;
  };
}

export function paintRanges(name: string, ranges: Range[]) {
  const highlight = CSS.highlights.get(name) ?? new Highlight();
  for (const range of ranges) highlight.add(range);
  CSS.highlights.set(name, highlight);
  return () => {
    for (const range of ranges) highlight.delete(range);
    if (!highlight.size) CSS.highlights.delete(name);
  };
}

/** Paints the matches on screen and half a screen around it, again as the text or the screen moves. */
export function paintMatches(chatId: string, query: string) {
  if (!query || typeof CSS === 'undefined' || !('highlights' in CSS)) return;
  const root = [...document.querySelectorAll<HTMLElement>('[data-mf-chat-thread]')].find(
    (el) => el.dataset.mfChatId === chatId,
  );
  if (!root) return;
  const find = hitFinder(query);
  let clear: (() => void) | undefined;
  let paintedAt = 0;
  let frame = 0;
  const paint = () => {
    frame = 0;
    const { top, bottom } = visibleArea(root);
    const around = (bottom - top) / 2;
    const ranges = find(root.querySelectorAll('[data-text-part]'), { top: top - around, bottom: bottom + around });
    clear?.();
    clear = paintRanges('mf-find-match', ranges);
    paintedAt = root.scrollTop;
  };
  const again = () => {
    frame ||= requestAnimationFrame(paint);
  };
  const onScroll = ({ target }: Event) => {
    if (target !== root || Math.abs(root.scrollTop - paintedAt) > root.clientHeight / 4) again();
  };
  paint();
  root.addEventListener('scroll', onScroll, { capture: true, passive: true });
  const resized = new ResizeObserver(again);
  for (const element of [root, ...root.children]) resized.observe(element);
  return () => {
    root.removeEventListener('scroll', onScroll, { capture: true });
    resized.disconnect();
    cancelAnimationFrame(frame);
    clear?.();
  };
}

/** Words the person once selected in a message, found and marked where they stand. */
import { paintRanges } from '@/features/chat/find/daemon-highlights';
import { rangeAt } from '@/features/chat/find/text-hits';

/** Line breaks, which a selection has between blocks and the text of an element does not, are not compared. */
export function findPassage(message: HTMLElement | undefined, words: string | undefined): Range | undefined {
  if (!message || !words?.trim()) return undefined;
  const parts = words.trim().split(/\s+/);
  const pattern = parts.map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*');
  const found = new RegExp(pattern, 'i').exec(message.textContent ?? '');
  return found ? rangeAt(message, { start: found.index, end: found.index + found[0].length }) : undefined;
}

/** The block the passage starts in: a Range can't be scrolled to. */
export const blockOf = (passage: Range | undefined): HTMLElement | undefined =>
  passage?.startContainer.parentElement?.closest<HTMLElement>('p, li, pre, td, th, h1, h2, h3, h4, h5, h6') ??
  undefined;

/** False where the browser can't paint a part of a text. */
export function markPassage(passage: Range, ms: number): boolean {
  if (typeof CSS === 'undefined' || !('highlights' in CSS)) return false;
  setTimeout(paintRanges('mf-find-active', [passage]), ms);
  return true;
}

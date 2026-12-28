import { BLOCKS } from './scroll-owner-state';

/** Where a reader is: the position, and the block they read, which finds the spot again after the column changed width. */
export interface ReadingPlace {
  top: number;
  block: { element: HTMLElement; offset: number } | null;
}

const offsetIn = (viewport: HTMLElement, element: HTMLElement) =>
  element.getBoundingClientRect().top - viewport.getBoundingClientRect().top;

/** Reads rects, not `elementFromPoint`: a dialog or a guest can lie over the transcript as its chat is left. */
export function readingPlace(viewport: HTMLElement): ReadingPlace {
  const line = viewport.clientHeight / 3;
  const element = [...viewport.querySelectorAll<HTMLElement>(BLOCKS)]
    .reverse()
    .find((block) => offsetIn(viewport, block) <= line);
  return { top: viewport.scrollTop, block: element ? { element, offset: offsetIn(viewport, element) } : null };
}

export function returnToPlace(viewport: HTMLElement, { top, block }: ReadingPlace): void {
  viewport.scrollTop = top;
  if (!block || !viewport.contains(block.element)) return;
  const moved = offsetIn(viewport, block.element) - block.offset;
  if (Math.abs(moved) >= 1) viewport.scrollTop += moved;
}

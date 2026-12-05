/** The scroll owner's record (`use-scroll-owner.ts`) and the small pieces that read or write it. */
import { AT_BOTTOM_PX } from './bottom-pin';
import type { ScrollTrace } from './scroll-owner-trace';

const BLOCKS = 'p, pre, table, li, h2, h3, img, [data-message-id], [data-history-item-id]';
/** How long the reader's downward input may take to bring the position to the bottom (a flick's momentum sends wheel events throughout). */
export const DOWN_INTENT_MS = 1000;

/** What the reader is looking at: the block a third of the way down the viewport. */
export function readerAnchor(viewport: HTMLElement) {
  const box = viewport.getBoundingClientRect();
  const hit = document.elementFromPoint(box.left + box.width / 2, box.top + viewport.clientHeight / 3);
  const row = hit?.closest<HTMLElement>(BLOCKS);
  return row && viewport.contains(row) ? { row, offset: row.getBoundingClientRect().top - box.top } : null;
}

export interface Near {
  row: HTMLElement;
  /** The block's top in the content, which a page above it moves by exactly the page's height. */
  at: number;
  scrollTop: number;
}

export interface OwnerState {
  following: boolean;
  /** When the reader last gave downward input (0: not since they last moved up or followed). */
  downAt: number;
  lastTop: number;
  /** The layout the owner last acted on: a scroll that comes with another one is the browser's, not the reader's. */
  seenHeight: number;
  seenClient: number;
  /**
   * The lowest content height since then, sampled when rows change while following: a shrink and a growth before the
   * same scroll event (a fold, then a new row) leave a net change that hides the shrink the browser clamped against.
   */
  minHeight: number;
  /**
   * The lowest bottom position (`scrollHeight - clientHeight`) since then, sampled (in a microtask) whenever the rows
   * or the footer under the viewport change while following. The browser clamps the position against every layout
   * it makes, and something reading layout between two commits makes one the resize callback never sees: the
   * composer clears (the viewport grows, the position clamps), then a queued row lands in it (the viewport shrinks
   * back) before the scroll event (#519). Only layouts a microtask apart are sampled: a footer that shrinks and grows
   * back within one task (an autosize that sets `height: auto` to measure) must not, so footer fields measure a copy.
   */
  lowest: number;
  published: boolean;
  listeners: Set<() => void>;
  restore: null | ReturnType<typeof readerAnchor>;
  near: Near | null;
  /** The frame that clears a record no resize used (a page that changed nothing's height). */
  staleFrame: number;
  away: boolean;
  /**
   * The frame that settles a move up nothing explains, made while the content grew (0: none pending). Until it runs
   * the owner holds its follow writes, so late reader input can release first; then it pins again (#519).
   */
  recovery: number;
  /** A pointer is down in the viewport: a move up now is a selection drag (or a finger), never the browser. */
  pressing: boolean;
  /** The opt-in diagnostic (`scroll-owner-trace.ts`); null when off. */
  trace: ScrollTrace | null;
}

export function createOwnerState(following: boolean, away: boolean): OwnerState {
  return {
    following,
    downAt: 0,
    lastTop: 0,
    seenHeight: 0,
    seenClient: 0,
    minHeight: 0,
    lowest: 0,
    published: following,
    listeners: new Set(),
    restore: null,
    near: null,
    staleFrame: 0,
    away,
    recovery: 0,
    pressing: false,
    trace: null,
  };
}

/** Records the position and the layout the owner has now acted on. */
export function seen(current: OwnerState, el: HTMLElement) {
  current.lastTop = el.scrollTop;
  current.seenHeight = el.scrollHeight;
  current.seenClient = el.clientHeight;
  current.minHeight = current.seenHeight;
  current.lowest = el.scrollHeight - el.clientHeight;
}

/**
 * Rows or the footer changed: while following, remember how low the content and the bottom position went before
 * the next scroll or resize.
 *
 * `removed`: nodes left the content or the footer in this change. WebKit can lay out while they are gone and what
 * replaces them is not in yet, which clamps the position by their height, and no sample sees that layout: by now the
 * content is as high as before, or higher (a run of steps folding into one row, a turn ending, #519), and the footer
 * as high as before (the task strip's rows being swapped). So the position found now is one a layout could have made,
 * unless a held pointer moved it.
 */
export function sampleLayout(current: OwnerState, el: HTMLElement, removed = false) {
  if (!current.following) return;
  current.minHeight = Math.min(current.minHeight, el.scrollHeight);
  current.lowest = Math.min(current.lowest, el.scrollHeight - el.clientHeight);
  if (removed && !current.pressing) current.lowest = Math.min(current.lowest, el.scrollTop);
}

/**
 * A move up that a layout the owner has not acted on yet explains: it stops at or below the lowest bottom position
 * sampled since, or the bottom of the lowest content (a clamp lands on one of those; a move that stops short of
 * them is kept too), or the browser anchored it by no more than the content shrank plus the viewport changed. Content that only grew explains no move
 * up, so any other move is someone scrolling (the reader's threaded scroll before its wheel event, a selection drag,
 * Find), even while a stream changes the layout every frame.
 */
export function layoutExplains(current: OwnerState, el: HTMLElement, top: number): boolean {
  const lowest = Math.min(current.lowest, Math.min(current.minHeight, el.scrollHeight) - el.clientHeight);
  if (top >= lowest - AT_BOTTOM_PX) return true;
  const shrink = Math.max(0, current.seenHeight - Math.min(current.minHeight, el.scrollHeight));
  const client = el.clientHeight - current.seenClient;
  if (shrink === 0 && client === 0) return false;
  return current.lastTop - top <= shrink + Math.abs(client) + 1;
}

/**
 * The content or the viewport changed since the owner last acted: the browser had a layout to move the position
 * against, even if the samples cannot say how far (WebKit moves it during growth by more than any sample, #519).
 */
export const layoutChanged = (current: OwnerState, el: HTMLElement) =>
  el.scrollHeight !== current.seenHeight ||
  el.clientHeight !== current.seenClient ||
  current.minHeight !== current.seenHeight;

/** Drops a pending recovery: reader input, a jump, a pin or teardown decided first. */
export function cancelRecovery(current: OwnerState) {
  if (!current.recovery) return;
  cancelAnimationFrame(current.recovery);
  current.recovery = 0;
}

/** The reader's downward input is recent enough to explain reaching the bottom. */
export const wantsDown = (current: OwnerState) =>
  current.downAt > 0 && performance.now() - current.downAt < DOWN_INTENT_MS;

/** A boolean others can read and subscribe to (`tailPending`). */
export function createFlag() {
  const listeners = new Set<() => void>();
  let value = false;
  return {
    get: () => value,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set: (next: boolean) => {
      if (next === value) return;
      value = next;
      listeners.forEach((listener) => listener());
    },
  };
}

/**
 * The reader's own scroll input, as the scroll owner reads it. Up releases follow; down
 * (or the End key) asks for it back. The scrollbar is hidden in the transcript, so there is no
 * drag to read. Typing in a field never counts. A pointer held down in the viewport (a selection
 * being dragged, a finger) is reported so a move up during it is never taken for the browser's.
 */
import type { ReleaseReason } from './scroll-owner-trace';

const UP_KEYS = new Set(['ArrowUp', 'PageUp', 'Home']);
const DOWN_KEYS = new Set(['ArrowDown', 'PageDown', ' ']);
const FIELDS = 'input, textarea, [contenteditable="true"]';
/** A click on a disclosure (a row the reader opens) is the reader taking over: it reads what opens. Only one that is closed and opens a row: collapsing a row, or a menu's trigger, is not the reader taking over. */
const DISCLOSURE = '[aria-expanded="false"]:not([aria-haspopup])';

export interface ScrollInputHandlers {
  /** The reader moved up, or opened a row: stop following. */
  release: (reason: ReleaseReason) => void;
  /** The reader moved down: following may resume once the bottom is reached. */
  down: () => void;
  /** The End key. */
  end: () => void;
  /** A pointer went down in the viewport (`true`) or came up anywhere (`false`). */
  press: (down: boolean) => void;
}

export function scrollsInside(viewport: HTMLElement, target: EventTarget | null, deltaY: number) {
  for (let node = target instanceof Element ? target : null; node && node !== viewport; node = node.parentElement) {
    if (deltaY < 0 ? node.scrollTop <= 0 : node.scrollHeight - node.clientHeight <= node.scrollTop) continue;
    if (['auto', 'scroll'].includes(getComputedStyle(node).overflowY)) return true;
  }
  return false;
}

function touchHandlers(viewport: HTMLElement, release: ScrollInputHandlers['release'], down: () => void) {
  let lastY: number | null = null;
  const touchStart = (event: TouchEvent) => {
    lastY = event.touches[0]?.clientY ?? null;
  };
  const touchMove = (event: TouchEvent) => {
    const y = event.touches[0]?.clientY;
    // A touchmove with no vertical movement (a sideways drag, a tap's jitter) scrolls nothing.
    if (y === undefined || y === lastY) return;
    const delta = (lastY ?? y) - y;
    lastY = y;
    if (!delta || scrollsInside(viewport, event.target, delta)) return;
    if (delta > 0) down();
    else release('touch');
  };
  return { touchStart, touchMove };
}

export function listenForScrollInput(viewport: HTMLElement, { release, down, end, press }: ScrollInputHandlers) {
  const wheel = (event: WheelEvent) => {
    if (!event.deltaY || scrollsInside(viewport, event.target, event.deltaY)) return;
    if (event.deltaY < 0) release('wheel');
    else down();
  };
  const selection = () => {
    const range = document.getSelection();
    if (range && !range.isCollapsed && viewport.contains(range.anchorNode)) release('selection');
  };
  const key = (event: KeyboardEvent) => {
    if ((event.target as Element).closest(FIELDS)) return;
    if (event.key === 'End') end();
    else if (UP_KEYS.has(event.key) || (event.key === ' ' && event.shiftKey)) release('key');
    else if (DOWN_KEYS.has(event.key)) down();
  };
  const { touchStart, touchMove } = touchHandlers(viewport, release, down);
  const click = (event: MouseEvent) => {
    if ((event.target as Element).closest(DISCLOSURE)) release('disclosure');
  };
  // Only the primary button selects (a jsdom pointer event has no button).
  const pointerDown = (event: PointerEvent) => !(event.button > 0) && press(true);
  const pointerUp = () => press(false);
  document.addEventListener('selectionchange', selection);
  viewport.addEventListener('wheel', wheel, { passive: true });
  viewport.addEventListener('touchstart', touchStart, { passive: true });
  viewport.addEventListener('touchmove', touchMove, { passive: true });
  viewport.addEventListener('keydown', key);
  viewport.addEventListener('click', click, true);
  viewport.addEventListener('pointerdown', pointerDown);
  window.addEventListener('pointerup', pointerUp);
  window.addEventListener('pointercancel', pointerUp);
  return () => {
    document.removeEventListener('selectionchange', selection);
    viewport.removeEventListener('wheel', wheel);
    viewport.removeEventListener('touchstart', touchStart);
    viewport.removeEventListener('touchmove', touchMove);
    viewport.removeEventListener('keydown', key);
    viewport.removeEventListener('click', click, true);
    viewport.removeEventListener('pointerdown', pointerDown);
    window.removeEventListener('pointerup', pointerUp);
    window.removeEventListener('pointercancel', pointerUp);
  };
}

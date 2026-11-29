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

export function listenForScrollInput(viewport: HTMLElement, { release, down, end, press }: ScrollInputHandlers) {
  const wheel = (event: WheelEvent) => (event.deltaY < 0 ? release('wheel') : event.deltaY > 0 && down());
  const key = (event: KeyboardEvent) => {
    if ((event.target as Element).closest(FIELDS)) return;
    if (event.key === 'End') end();
    else if (UP_KEYS.has(event.key) || (event.key === ' ' && event.shiftKey)) release('key');
    else if (DOWN_KEYS.has(event.key)) down();
  };
  let lastY: number | null = null;
  const touchStart = (event: TouchEvent) => {
    lastY = event.touches[0]?.clientY ?? null;
  };
  const touchMove = (event: TouchEvent) => {
    const y = event.touches[0]?.clientY;
    // A touchmove with no vertical movement (a sideways drag, a tap's jitter) scrolls nothing.
    if (y === undefined || y === lastY) return;
    // A finger moving up scrolls the content down.
    if (lastY !== null && y < lastY) down();
    else release('touch');
    lastY = y;
  };
  const click = (event: MouseEvent) => {
    if ((event.target as Element).closest(DISCLOSURE)) release('disclosure');
  };
  // Only the primary button selects (a jsdom pointer event has no button).
  const pointerDown = (event: PointerEvent) => !(event.button > 0) && press(true);
  const pointerUp = () => press(false);
  viewport.addEventListener('wheel', wheel, { passive: true });
  viewport.addEventListener('touchstart', touchStart, { passive: true });
  viewport.addEventListener('touchmove', touchMove, { passive: true });
  viewport.addEventListener('keydown', key);
  viewport.addEventListener('click', click, true);
  viewport.addEventListener('pointerdown', pointerDown);
  window.addEventListener('pointerup', pointerUp);
  window.addEventListener('pointercancel', pointerUp);
  return () => {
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

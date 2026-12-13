/**
 * The reader's own scroll input, as the scroll owner reads it. Up releases follow; down
 * (or the End key) asks for it back. The scrollbar is hidden in the transcript, so there is no
 * drag to read. Typing in a field never counts. A pointer held down in the viewport (a selection
 * being dragged, a finger) is reported so a move up during it is never taken for the browser's.
 */
import type { ReleaseReason } from './scroll-owner-trace';
import { listenForGestures } from './transcript-gestures';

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
  const stop = listenForGestures(
    viewport,
    (direction, source) => {
      if (source === 'end') end();
      else if (direction === 'up') release(source);
      else down();
    },
    true,
  );
  const selection = () => {
    const range = document.getSelection();
    if (range && !range.isCollapsed && viewport.contains(range.anchorNode)) release('selection');
  };
  const click = (event: MouseEvent) => {
    if ((event.target as Element).closest(DISCLOSURE)) release('disclosure');
  };
  // Only the primary button selects (a jsdom pointer event has no button).
  const pointerDown = (event: PointerEvent) => !(event.button > 0) && press(true);
  const pointerUp = () => press(false);
  document.addEventListener('selectionchange', selection);
  viewport.addEventListener('click', click, true);
  viewport.addEventListener('pointerdown', pointerDown);
  window.addEventListener('pointerup', pointerUp);
  window.addEventListener('pointercancel', pointerUp);
  return () => {
    document.removeEventListener('selectionchange', selection);
    stop();
    viewport.removeEventListener('click', click, true);
    viewport.removeEventListener('pointerdown', pointerDown);
    window.removeEventListener('pointerup', pointerUp);
    window.removeEventListener('pointercancel', pointerUp);
  };
}

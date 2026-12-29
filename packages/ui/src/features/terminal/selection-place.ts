import type { Terminal } from '@xterm/xterm';

const BAR_HEIGHT = 38;
const HALF_BAR_WIDTH = 100;

/** The selected text in the pane's pixels. Null while it is scrolled away. */
function selectionBox(term: Terminal, container: Element | null) {
  const range = term.getSelectionPosition?.();
  const screen = term.element?.querySelector('.xterm-screen');
  if (!range || !screen || !container) return null;
  const top = term.buffer.active.viewportY;
  const [first, last] = [range.start.y - top, range.end.y - top];
  if (last < 0 || first >= term.rows) return null;
  const [box, pane] = [screen.getBoundingClientRect(), container.getBoundingClientRect()];
  const [row, column] = [box.height / term.rows, box.width / term.cols];
  const [from, to] = first === last ? [range.start.x, range.end.x] : [0, term.cols];
  return {
    pane,
    x: box.left - pane.left + from * column,
    y: box.top - pane.top + first * row,
    w: (to - from) * column,
    h: (last - first + 1) * row,
  };
}

/** Right above the selected text, or below it without room. */
export function selectionPlace(term: Terminal, container: Element | null) {
  const box = selectionBox(term, container);
  if (!box) return null;
  const { pane, x, y, w, h } = box;
  const above = y - BAR_HEIGHT;
  const below = Math.min(y + h + 4, pane.height - BAR_HEIGHT);
  return {
    top: above >= 0 ? above : below,
    left: Math.max(HALF_BAR_WIDTH, Math.min(x + w / 2, pane.width - HALF_BAR_WIDTH)),
  };
}

/** The part of the selected text that shows, as parts of the pane's width and height. */
export function selectionArea(term: Terminal, container: Element | null) {
  const box = selectionBox(term, container);
  if (!box) return null;
  const [width, height] = [box.pane.width || 1, box.pane.height || 1];
  const y = Math.max(0, box.y);
  return { x: box.x / width, y: y / height, w: box.w / width, h: (Math.min(box.y + box.h, height) - y) / height };
}

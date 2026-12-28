import type { Terminal } from '@xterm/xterm';

const BAR_HEIGHT = 38;
const HALF_BAR_WIDTH = 100;

/** Right above the selected text, or below it without room. Null while the text is scrolled away. */
export function selectionPlace(term: Terminal, container: Element | null) {
  const range = term.getSelectionPosition?.();
  const screen = term.element?.querySelector('.xterm-screen');
  if (!range || !screen || !container) return null;
  const top = term.buffer.active.viewportY;
  const [first, last] = [range.start.y - top, range.end.y - top];
  if (last < 0 || first >= term.rows) return null;
  const [box, pane] = [screen.getBoundingClientRect(), container.getBoundingClientRect()];
  const row = box.height / term.rows;
  const above = box.top - pane.top + first * row - BAR_HEIGHT;
  const below = Math.min(box.top - pane.top + (last + 1) * row + 4, pane.height - BAR_HEIGHT);
  const middle = first === last ? (range.start.x + range.end.x) / 2 / term.cols : 0.5;
  const left = box.left - pane.left + middle * box.width;
  return {
    top: above >= 0 ? above : below,
    left: Math.max(HALF_BAR_WIDTH, Math.min(left, pane.width - HALF_BAR_WIDTH)),
  };
}

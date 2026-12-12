import { SCROLLBAR_DRAG_EVENT } from '@/lib/overlay-scrollbars/thumb';
import { isAtBottom } from './bottom-pin';

const CHAIN_MS = 100;
const UP_KEYS = new Set(['ArrowUp', 'PageUp', 'Home']);
const DOWN_KEYS = new Set(['ArrowDown', 'PageDown', 'End']);
const FIELDS = 'input, textarea, [contenteditable="true"]';

type Direction = 'up' | 'down';
type Source = 'wheel' | 'touch' | 'key' | 'end';
type Gesture = (direction: Direction, source: Source) => void;

// Follow and paging both capture scroll before the owner consumes its layout samples.
const layoutChecks = new WeakMap<HTMLElement, (top: number) => boolean>();

export function registerLayoutCheck(viewport: HTMLElement, explains: (top: number) => boolean) {
  layoutChecks.set(viewport, explains);
  return () => layoutChecks.delete(viewport);
}

function nestedScroller(viewport: HTMLElement, target: Element) {
  for (let node: Element | null = target; node && node !== viewport; node = node.parentElement) {
    if (node.scrollHeight <= node.clientHeight) continue;
    if (['auto', 'scroll'].includes(getComputedStyle(node).overflowY)) return node;
  }
  return null;
}

// WebKit can deliver the wheel after the scroll, even when only the inner scroller reached its edge.
function scrollChain(viewport: HTMLElement, gesture: Gesture) {
  let top = viewport.scrollTop;
  let moved: { direction: Direction; at: number } | undefined;
  let pending: { direction: Direction; at: number; source: Source } | undefined;
  const scroll = (event: Event) => {
    moved = undefined;
    if (event.target !== viewport) return;
    const nextTop = viewport.scrollTop;
    if (nextTop === top) return;
    const direction = nextTop < top ? 'up' : 'down';
    top = nextTop;
    const previous = pending;
    pending = undefined;
    if (direction === 'up' && (layoutChecks.get(viewport)?.(nextTop) ?? isAtBottom(viewport))) return;
    const at = performance.now();
    if (previous?.direction === direction && at - previous.at < CHAIN_MS) gesture(direction, previous.source);
    else moved = { direction, at };
  };
  const input = (event: Event, delta: number, source: Source) => {
    if (!delta || !(event.target instanceof Element) || event.target.closest(FIELDS)) return;
    const recent = moved;
    moved = undefined;
    pending = undefined;
    const direction = delta < 0 ? 'up' : 'down';
    const inner = nestedScroller(viewport, event.target);
    if (!inner) return gesture(direction, source);
    if (delta < 0 ? inner.scrollTop > 0 : inner.scrollTop < inner.scrollHeight - inner.clientHeight - 1) return;
    const at = performance.now();
    if (source === 'wheel' && recent?.direction === direction && at - recent.at < CHAIN_MS) gesture(direction, source);
    else pending = { direction, at, source: source === 'end' ? 'key' : source };
  };
  return { input, scroll };
}

export function listenForGestures(viewport: HTMLElement, gesture: Gesture, includeSpace = false) {
  const { input, scroll } = scrollChain(viewport, gesture);
  const wheel = (event: WheelEvent) => input(event, event.deltaY, 'wheel');
  const key = (event: KeyboardEvent) => {
    if (includeSpace && event.key === ' ') input(event, event.shiftKey ? -1 : 1, 'key');
    else if (UP_KEYS.has(event.key)) input(event, -1, 'key');
    else if (DOWN_KEYS.has(event.key)) input(event, 1, event.key === 'End' ? 'end' : 'key');
  };
  let lastY: number | undefined;
  const touchStart = (event: TouchEvent) => {
    lastY = event.touches[0]?.clientY;
  };
  const touchMove = (event: TouchEvent) => {
    const y = event.touches[0]?.clientY;
    if (lastY !== undefined && y !== undefined) input(event, lastY - y, 'touch');
    lastY = y;
  };
  viewport.addEventListener('scroll', scroll, true);
  viewport.addEventListener('wheel', wheel, { passive: true });
  viewport.addEventListener('touchstart', touchStart, { passive: true });
  viewport.addEventListener('touchmove', touchMove, { passive: true });
  viewport.addEventListener('keydown', key);
  return () => {
    viewport.removeEventListener('scroll', scroll, true);
    viewport.removeEventListener('wheel', wheel);
    viewport.removeEventListener('touchstart', touchStart);
    viewport.removeEventListener('touchmove', touchMove);
    viewport.removeEventListener('keydown', key);
  };
}

export function listenForPageGesture(
  viewport: HTMLElement,
  direction: Direction,
  near: () => boolean,
  load: () => Promise<boolean>,
) {
  let armed = false;
  const check = () => {
    if (!armed || !near()) return;
    armed = false;
    void load().catch(() => undefined);
  };
  const arm = () => {
    armed = true;
    check();
  };
  const stop = listenForGestures(viewport, (input) => {
    if (input === direction) arm();
  });
  viewport.addEventListener(SCROLLBAR_DRAG_EVENT, arm);
  viewport.addEventListener('scroll', check, { passive: true });
  return () => {
    stop();
    viewport.removeEventListener(SCROLLBAR_DRAG_EVENT, arm);
    viewport.removeEventListener('scroll', check);
  };
}

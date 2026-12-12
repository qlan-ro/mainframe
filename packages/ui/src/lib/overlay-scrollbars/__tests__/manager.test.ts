// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { installOverlayScrollbars } from '../manager';
import { SCROLLBAR_DRAG_EVENT } from '../thumb';

interface Area {
  axis?: 'x' | 'y';
  view?: number;
  full?: number;
  position?: number;
  at?: [x: number, y: number];
  overflow?: string;
  scrollbar?: string;
  /** The size of a clipping ancestor at the window's origin. */
  within?: [width: number, height: number];
  parent?: Element;
}

function makeBox(parent: Element, overflow: string, [x, y]: [number, number], [width, height]: [number, number]) {
  const el = document.createElement('div');
  Object.assign(el.style, { overflow, overflowX: overflow, overflowY: overflow });
  Object.defineProperties(el, { clientWidth: { value: width }, clientHeight: { value: height } });
  el.getBoundingClientRect = () => new DOMRect(x, y, width, height);
  parent.append(el);
  return el;
}

/** An area 100px across that shows 200px of 400, and like a browser's, keeps its offset to whole px inside the range. */
function makeScroller(area: Area = {}): HTMLDivElement {
  const { axis = 'y', view = 200, full = 400, at = [0, 0], overflow = 'auto', within } = area;
  const parent = within ? makeBox(document.body, 'hidden', [0, 0], within) : (area.parent ?? document.body);
  const el = makeBox(parent, overflow, at, axis === 'y' ? [100, view] : [view, 100]);
  if (area.scrollbar) el.dataset.scrollbar = area.scrollbar;
  let offset = area.position ?? 0;
  Object.defineProperties(el, {
    scrollHeight: { value: axis === 'y' ? full : 100, configurable: true },
    scrollWidth: { value: axis === 'x' ? full : 100 },
    scrollTop: {
      get: () => offset,
      set: (top: number) => (offset = Math.round(Math.min(Math.max(top, 0), el.scrollHeight - view))),
    },
  });
  el.scrollTo = ((to: ScrollToOptions) => void (el.scrollTop = to.top!)) as typeof el.scrollTo;
  el.scrollBy = ((by: ScrollToOptions) => void (el.scrollTop += by.top!)) as typeof el.scrollBy;
  return el;
}

const thumbs = () => [...document.querySelectorAll<HTMLElement>('.mf-scrollbar')];
const isShown = () => thumbs()[0]?.hasAttribute('data-visible') === true;
const hover = (el: Element) => el.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
const mouse = (thumb: HTMLElement, type: string, clientY: number) =>
  thumb.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientY }));

/** Scrolls and lets the next frame place the thumb. */
function scrollTo(el: Element, top: number): void {
  el.scrollTop = top;
  el.dispatchEvent(new Event('scroll'));
  vi.advanceTimersByTime(17);
}

/** Answers `elementsFromPoint` by the distance along the axis, topmost first, under another area's thumb. */
function paint(layers: (along: number) => Element[], axis: 'x' | 'y' = 'y'): void {
  const otherThumb = document.createElement('div');
  otherThumb.className = 'mf-scrollbar';
  document.elementsFromPoint = (x, y) => [otherThumb, ...layers(axis === 'y' ? y : x)];
}

let uninstall: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  uninstall = installOverlayScrollbars();
});

afterEach(() => {
  uninstall();
  vi.useRealTimers();
  document.body.replaceChildren();
  Reflect.deleteProperty(document, 'elementsFromPoint');
});

it('shows the thumb of the nearest area while it scrolls or is hovered, then fades it', () => {
  const inner = makeScroller({ parent: makeScroller() });
  const child = document.createElement('p');
  inner.append(child);

  scrollTo(inner, 0);
  expect(isShown(), 'scrolling').toBe(true);
  scrollTo(inner, 100);
  expect(thumbs()[0]!.style.top).toBe('51px');
  vi.advanceTimersByTime(1_000);
  expect(isShown(), 'after the scroll').toBe(false);

  hover(child);
  vi.advanceTimersByTime(5_000);
  expect(isShown(), 'hovered').toBe(true);
  expect(thumbs()).toHaveLength(1);
  hover(document.body);
  vi.advanceTimersByTime(800);
  expect(isShown(), 'just left').toBe(true);
  vi.advanceTimersByTime(200);
  expect(isShown(), 'left').toBe(false);
});

// A 200px view has a 196px track inside its 2px insets, so half the content makes a 98px thumb.
it.each<[string, Area, [left: number, top: number, width: number, height: number] | null]>([
  ['2px from the start', { at: [50, 100] }, [140, 102, 10, 98]],
  ['2px from the end', { position: 200 }, [90, 100, 10, 98]],
  ['inside the track when pulled past the start', { position: -40 }, [90, 2, 10, 98]],
  ['inside the track when pulled past the end', { position: 900 }, [90, 100, 10, 98]],
  ['along the bottom of a sideways area', { axis: 'x', at: [50, 100] }, [52, 190, 98, 10]],
  ['at least 24px long', { full: 100_000 }, [90, 2, 10, 24]],
  ['for 2px of overflow', { view: 20, full: 22 }, [90, 2, 10, 16]],
  ['never for a rounding pixel of overflow', { full: 201 }, null],
  ['never in an area with no height', { view: 0 }, null],
  ['never in an area that clips', { overflow: 'hidden' }, null],
  ['never in an area that opts out', { scrollbar: 'none' }, null],
  ['cut to what an ancestor leaves visible', { within: [100, 50] }, [90, 2, 10, 48]],
  ['never when an ancestor leaves too little of it', { within: [100, 6] }, null],
  ['never when a panel covers its edge', { within: [95, 200] }, null],
  ['beside a border that clips the right edge', { within: [99, 200] }, [89, 2, 10, 98]],
  ['above a border that clips the bottom edge', { axis: 'x', within: [200, 98] }, [2, 88, 98, 10]],
])('draws the thumb %s', (_where, area, expected) => {
  hover(makeScroller(area));
  const drawn = thumbs().filter((thumb) => !thumb.hidden);
  expect(drawn.map(({ style }) => [style.left, style.top, style.width, style.height].map(parseFloat))).toEqual(
    expected ? [expected] : [],
  );
});

it.each<[string, 'x' | 'y', covered: (along: number) => boolean, clipPath: string | null]>([
  ['hides under a dialog that covers it', 'y', () => true, null],
  ['hides when only a sliver is uncovered', 'y', (y) => y < 95, null],
  // The thumb runs from 2 to 100 in the window.
  ['leaves its start to a popover', 'y', (y) => y < 20, 'polygon(0px 18px, 100% 18px, 100% 98px, 0px 98px)'],
  ['leaves its start sideways', 'x', (x) => x < 20, 'polygon(18px 0px, 18px 100%, 98px 100%, 98px 0px)'],
  [
    'keeps both ends when its middle is covered, and gives up a pixel at most',
    'y',
    (y) => y >= 40 && y < 52,
    'polygon(0px 0px, 100% 0px, 100% 37px, 0px 37px, 0px 50px, 100% 50px, 100% 98px, 0px 98px)',
  ],
])('%s, until it is uncovered', (_what, axis, covered, clipPath) => {
  const scroller = makeScroller({ axis });
  const cover = document.createElement('div');
  paint(() => [scroller], axis);
  hover(scroller);
  const thumb = thumbs()[0]!;
  const state = () => (thumb.hidden ? null : thumb.style.clipPath);
  expect(state()).toBe('');

  paint((along) => (covered(along) ? [cover, scroller] : [scroller]), axis);
  vi.advanceTimersByTime(300);
  expect(state()).toBe(clipPath);

  paint(() => [scroller], axis);
  vi.advanceTimersByTime(300);
  expect(state()).toBe('');
});

it('shows over a resize edge, and leaves the outermost pixels to it', () => {
  const scroller = makeScroller();
  hover(scroller);
  expect(thumbs()[0]!.style.width).toBe('10px');
  const edge = document.createElement('button');
  edge.setAttribute('data-edge-handle', '');
  paint(() => [edge, scroller]);
  vi.advanceTimersByTime(300);
  expect(thumbs()[0]).toMatchObject({ hidden: false, style: { left: '90px', width: '8px' } });
});

it('hit-tests a spot once, however many frames scroll past it, until a resize or a recheck', () => {
  const scroller = makeScroller();
  const popover = document.createElement('div');
  let calls = 0;
  let edge = 60;
  paint((y) => {
    calls += 1;
    return y < edge ? [popover, scroller] : [scroller];
  });
  vi.advanceTimersByTime(1);
  hover(scroller);
  const thumb = thumbs()[0]!;
  const clippedTo = (px: number) => `polygon(0px ${px}px, 100% ${px}px, 100% 98px, 0px 98px)`;
  expect(thumb.style.clipPath).toBe(clippedTo(58));

  calls = 0;
  for (let i = 0; i < 5; i++) scrollTo(scroller, 0);
  expect(calls).toBe(0);
  // 24.5px down the track: its two ends and the three grid points that are new, of the twenty or so in a scan.
  scrollTo(scroller, 50);
  expect(thumb.style.clipPath).toBe(clippedTo(33.5));
  expect(calls).toBeLessThanOrEqual(5);

  edge = 70;
  scrollTo(scroller, 50);
  expect(thumb.style.clipPath, 'a scroll alone').toBe(clippedTo(33.5));
  window.dispatchEvent(new Event('resize'));
  scrollTo(scroller, 50);
  expect(thumb.style.clipPath, 'a resize in the frame of a scroll').toBe(clippedTo(43.5));

  edge = 0;
  vi.advanceTimersByTime(250);
  expect(thumb.style.clipPath, 'a recheck').toBe('');
});

it('scrolls the area by the share the thumb is dragged', () => {
  const scroller = makeScroller();
  hover(scroller);
  const thumb = thumbs()[0]!;
  const dragTo = (y: number) => {
    mouse(thumb, 'pointermove', y);
    return scroller.scrollTop;
  };
  mouse(thumb, 'pointerdown', 10);
  expect(dragTo(59)).toBe(100);
  expect(dragTo(208), 'past the end').toBe(200);
  expect(dragTo(108), 'back, still past the end').toBe(200);
  expect(dragTo(59), 'back on the thumb').toBe(100);

  // History loads above: the area doubles and its anchor moves the view down by as much.
  Object.defineProperty(scroller, 'scrollHeight', { value: 800 });
  scroller.scrollTop = 500;
  // Track 196, thumb 49: 600px of range over 147px of travel.
  expect(dragTo(10), 'after a prepend').toBe(300);

  mouse(thumb, 'pointerup', 10);
  expect(dragTo(59), 'released').toBe(300);
});

it('does not lose slow drags to whole-pixel scroll offsets', () => {
  const scroller = makeScroller({ full: 230 });
  hover(scroller);
  const thumb = thumbs()[0]!;
  mouse(thumb, 'pointerdown', 10);
  // Track 196, thumb 170.4: each px of the drag is 1.17px of the 30px range.
  for (let y = 11; y <= 23; y++) mouse(thumb, 'pointermove', y);
  expect(scroller.scrollTop).toBe(15);
});

it('holds a grabbed thumb until release, and keeps the grab from whatever would close on it', () => {
  const scroller = makeScroller();
  hover(scroller);
  const thumb = thumbs()[0]!;
  const onGrab = vi.fn();
  scroller.addEventListener(SCROLLBAR_DRAG_EVENT, onGrab);
  const outside = vi.fn();
  const teardown = new AbortController();
  for (const type of ['pointerdown', 'mousedown']) document.addEventListener(type, outside, teardown);

  mouse(thumb, 'pointerdown', 10);
  mouse(thumb, 'mousedown', 10);
  teardown.abort();
  expect(onGrab).toHaveBeenCalledTimes(1);
  expect(outside).not.toHaveBeenCalled();

  paint(() => [document.createElement('dialog')]);
  hover(document.body);
  vi.advanceTimersByTime(5_000);
  expect(isShown()).toBe(true);
  expect(thumb.hidden, 'dragged under a dialog').toBe(false);
  expect(thumb.style.clipPath).toBe('');

  mouse(thumb, 'pointerup', 10);
  vi.advanceTimersByTime(1_000);
  expect(isShown()).toBe(false);
});

it('passes a wheel over the thumb on to the area', () => {
  const scroller = makeScroller();
  hover(scroller);
  const onWheel = vi.fn();
  scroller.addEventListener('wheel', onWheel);
  thumbs()[0]!.dispatchEvent(new WheelEvent('wheel', { deltaY: 30, cancelable: true }));
  expect(onWheel).toHaveBeenCalledTimes(1);
  expect(scroller.scrollTop).toBe(30);
});

it('removes the thumb of an area that unmounts, and every thumb on teardown', () => {
  const scroller = makeScroller();
  hover(scroller);
  scroller.remove();
  vi.advanceTimersByTime(300);
  expect(thumbs()).toHaveLength(0);

  hover(makeScroller());
  expect(thumbs()).toHaveLength(1);
  uninstall();
  expect(thumbs()).toHaveLength(0);
});

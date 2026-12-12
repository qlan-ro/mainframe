/**
 * The virtualized list's bottom pin. jsdom has no layout, no paint and no ResizeObserver, so these tests call the
 * observer's callback by hand: "before paint" means the position is written when the callback returns, with no
 * animation frame run.
 */
import { act, render } from '@testing-library/react';
import { useLayoutEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emitUserSent } from '../../controller/user-sent';
import { useThreadBottomPin } from '../use-thread-bottom-pin';
import {
  RecordingResizeObserver,
  createViewport,
  flushFrame,
  frames,
  installPinDoubles,
  notifyResize,
} from './pin-viewport-fixture';

installPinDoubles();
afterEach(() => void Reflect.deleteProperty(document, 'caretRangeFromPoint'));

let pin: ReturnType<typeof useThreadBottomPin>;
let viewport: ReturnType<typeof createViewport>;
let view: ReturnType<typeof render>;
/** What `isFollowing` tells a child's layout effect as its session commits: auto-folding asks it there. */
let toldChild: boolean[];
const content = document.createElement('div');
const footer = document.createElement('div');

function Child({ id, isFollowing }: { id: string; isFollowing: () => boolean }) {
  useLayoutEffect(() => void toldChild.push(isFollowing()), [id, isFollowing]);
  return null;
}
function Thread({ id }: { id: string }) {
  const current = useThreadBottomPin(id);
  useLayoutEffect(() => {
    pin = current;
  });
  return <Child id={id} isFollowing={current.isFollowing} />;
}
/** A viewport 100 px high over 1000 px, or over no rows yet (`height` 100). */
function mountPin(height = 1_000) {
  toldChild = [];
  viewport = createViewport();
  viewport.resize(height);
  view = render(<Thread id="chat-1" />);
  act(() => {
    pin.contentRef(content);
    pin.footerRef(footer);
    pin.viewportRef(viewport.element);
  });
}
const top = () => viewport.element.scrollTop;
const observer = () => RecordingResizeObserver.instances[RecordingResizeObserver.instances.length - 1]!;
const scrollEvent = () => viewport.element.dispatchEvent(new Event('scroll'));
/** The reader scrolls there: the position and its event. */
const readAt = (position: number) => viewport.scrollTo(position);
/** The content is `height` high, and its resize and the next frame are delivered. */
const grow = (height: number) => (viewport.resize(height), notifyResize());
const wheelUp = () => viewport.element.dispatchEvent(new WheelEvent('wheel', { deltaY: -300 }));
/** One resize callback as the browser delivers it, before paint; no frame runs. */
const resizeBeforePaint = (height: number) =>
  act(() => {
    viewport.resize(height);
    observer().callback([], observer());
  });
/** Frames pass with no resize, so the opening is over. */
const settle = () =>
  act(() => {
    for (let frame = 0; frame < 3; frame++) flushFrame();
  });
function press(key: string, init: KeyboardEventInit = {}, target: HTMLElement = viewport.element) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  act(() => void target.dispatchEvent(event));
  return event;
}

describe('following', () => {
  it('watches the content, the composer and the viewport itself for a resize', () => {
    mountPin();
    const watched = observer().observe.mock.calls.map(([element]) => element as Element);
    expect(watched).toEqual(expect.arrayContaining([content, footer, viewport.element]));
  });

  it.each<[string, number, () => void]>([
    ['content that grows', 1_200, () => grow(1_300)],
    ['content that shrinks and grows back', 900, () => (viewport.resize(400), grow(1_000))],
    [
      'a shrink whose clamp WebKit reports after the next growth',
      1_100,
      () => (viewport.resize(800), viewport.resize(1_200), scrollEvent(), flushFrame()),
    ],
    [
      'layout scroll events before the resize frame',
      1_100,
      () => (viewport.resize(1_200), viewport.scrollTo(1_050), scrollEvent(), notifyResize()),
    ],
    ['the reader coming back to the bottom', 1_100, () => (readAt(250), readAt(900), grow(1_200))],
    [
      'growth before the scroll event that reaches the bottom',
      1_000,
      () => (readAt(250), (viewport.element.scrollTop = 900), grow(1_100)),
    ],
  ])('ends at the bottom after %s', (_, bottom, run) => {
    mountPin();
    act(run);
    expect(top()).toBe(bottom);
    expect(pin.isFollowing()).toBe(true);
  });

  it.each<[string, number, () => void]>([
    [
      'streams while they read',
      250,
      () => {
        readAt(250);
        for (let i = 0; i < 30; i++) observer().callback([], observer());
      },
    ],
    ['grows as they wheel up', 600, () => (wheelUp(), viewport.resize(1_200), readAt(600), notifyResize())],
    [
      'is hidden, reports no size and comes back',
      250,
      () => {
        readAt(250);
        viewport.setVisible(false);
        scrollEvent();
        notifyResize();
        viewport.setVisible(true);
        notifyResize();
      },
    ],
    ['renders again in the same session', 250, () => (readAt(250), view.rerender(<Thread id="chat-1" />))],
  ])('leaves a reader who scrolled up in place when the transcript %s', (_, place, run) => {
    mountPin();
    act(run);
    expect(top()).toBe(place);
    expect(pin.isFollowing()).toBe(false);
    expect(frames).toHaveLength(0);
  });

  it('keeps the text a reader sees in place when a new width reflows it, until that text leaves', () => {
    mountPin();
    const text = viewport.element.appendChild(document.createTextNode('Visible text'));
    const range = document.createRange();
    range.setStart(text, 0);
    let width = 600;
    let textTop = 262;
    Object.defineProperty(viewport.element, 'clientWidth', { get: () => width });
    document.caretRangeFromPoint = () => range;
    range.getBoundingClientRect = () => ({ top: textTop - top() }) as DOMRect;
    const reflow = (nextWidth: number, by: number) =>
      act(() => {
        width = nextWidth;
        textTop += by;
        // A scroll event ahead of the resize: the text is still the one read at the old width.
        scrollEvent();
        notifyResize();
      });
    act(() => readAt(250));
    reflow(380, 190);
    expect(top()).toBe(440);
    reflow(380, 0);
    expect(top()).toBe(440);
    text.remove();
    reflow(600, -190);
    expect(top()).toBe(440);
  });
});

describe('opening a session', () => {
  it('is at the tail before each frame paints until the list stops resizing, then a frame late; so is the next one', () => {
    mountPin(100);
    resizeBeforePaint(40_000);
    expect(top()).toBe(39_900);
    resizeBeforePaint(45_000);
    expect(top()).toBe(44_900);
    settle();
    resizeBeforePaint(46_000);
    expect(top()).toBe(44_900);
    act(flushFrame);
    expect(top()).toBe(45_900);

    view.rerender(<Thread id="chat-2" />);
    resizeBeforePaint(8_000);
    resizeBeforePaint(9_000);
    expect(top()).toBe(8_900);
  });

  it.each<[string, () => void]>([
    ['the reader’s first scroll input', () => void wheelUp()],
    ['a fold or prepend that takes the lock', () => pin.beginInteraction()()],
  ])('stops writing before paint at %s', (_, interrupt) => {
    mountPin(100);
    resizeBeforePaint(40_000);
    act(interrupt);
    resizeBeforePaint(41_000);
    expect(top()).toBe(39_900);
  });

  it('follows the next session from its commit, though the reader had scrolled up and held a lock in the last one', () => {
    mountPin();
    act(() => readAt(250));
    const staleRelease = pin.beginInteraction();
    view.rerender(<Thread id="chat-2" />);
    expect(toldChild[toldChild.length - 1]).toBe(true);
    expect(top()).toBe(900);
    act(staleRelease);
    expect(pin.isFollowing()).toBe(true);
    act(() => grow(3_000));
    expect(top()).toBe(2_900);
  });
});

describe('the reader’s way back and up', () => {
  it.each<[string, () => void]>([
    ['End', () => expect(press('End').defaultPrevented).toBe(true)],
    ['the scroll-to-bottom button', () => act(() => pin.pinToBottom())],
    ['their own send', () => act(() => emitUserSent(['chat-1']))],
  ])('%s jumps to the bottom and follows again; a send in another chat does not', (_, comeBack) => {
    mountPin();
    act(() => readAt(250));
    act(() => emitUserSent(['chat-2']));
    expect(top()).toBe(250);
    comeBack();
    expect(top()).toBe(900);
    act(() => grow(1_400));
    expect(top()).toBe(1_300);
  });

  it('Home goes to the top of the loaded history, ahead of a pending follow frame', () => {
    mountPin();
    settle();
    resizeBeforePaint(1_200);
    expect(press('Home').defaultPrevented).toBe(true);
    act(flushFrame);
    expect(top()).toBe(0);
    expect(pin.isFollowing()).toBe(false);
  });

  it('leaves Home to an editor, and to a selection being extended', () => {
    mountPin();
    const field = viewport.element.appendChild(document.createElement('textarea'));
    expect(press('Home', {}, field).defaultPrevented).toBe(false);
    expect(press('Home', { shiftKey: true }).defaultPrevented).toBe(false);
    expect(top()).toBe(900);
  });

  it('tells the button only when the pin flips', () => {
    mountPin();
    const listener = vi.fn();
    const unsubscribe = pin.subscribePinned(listener);
    act(() => readAt(250));
    act(() => readAt(200));
    expect(listener).toHaveBeenCalledTimes(1);
    act(() => pin.pinToBottom());
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
    act(() => readAt(250));
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe('a lock held by a fold, a prepend or a jump', () => {
  it('suspends pending follow work and keeps the position its holder leaves', () => {
    mountPin();
    settle();
    resizeBeforePaint(1_200);
    const release = pin.beginInteraction();
    act(() => (readAt(500), flushFrame()));
    expect(top()).toBe(500);
    act(release);
    act(notifyResize);
    expect(top()).toBe(500);
  });

  it('makes a jump to the bottom wait for its release', () => {
    mountPin();
    act(() => readAt(250));
    const release = pin.beginInteraction();
    act(() => pin.pinToBottom());
    expect(top()).toBe(250);
    expect(pin.isPinned()).toBe(true);
    // The holder moves the position and the content grows meanwhile.
    viewport.element.scrollTop = 400;
    viewport.resize(1_500);
    act(release);
    expect(top()).toBe(1_400);
    expect(pin.isFollowing()).toBe(true);
  });
});

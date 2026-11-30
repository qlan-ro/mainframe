// @vitest-environment jsdom
/**
 * The scroll owner when rows leave the content and others take their place in one commit. Traced in the app
 * (2026-11-29): two steps folded into one row as a new step landed, the position came back 52 px up and the content
 * was exactly as high as before, so nothing the owner sampled explained the move and it let follow go. WebKit lays
 * the content out with the rows gone and their replacements not in yet (it does so between two tasks without any
 * layout read), which clamps the position by what left.
 */
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useScrollOwner } from '../use-scroll-owner';

class FakeResizeObserver {
  observe() {}
  disconnect() {}
}

const layout = { height: 2000, client: 500, top: 0 };
const DRIVEN = {
  clientHeight: { get: () => layout.client, configurable: true },
  scrollHeight: { get: () => layout.height, configurable: true },
  scrollTop: {
    get: () => layout.top,
    set: (value: number) => {
      layout.top = Math.max(0, Math.min(layout.height - layout.client, value));
    },
    configurable: true,
  },
};

let owner: ReturnType<typeof useScrollOwner>;
function Harness() {
  owner = useScrollOwner('thread', 'chat');
  return (
    <div ref={owner.setViewport} data-testid="viewport" tabIndex={-1}>
      <div ref={owner.setContent} data-testid="content">
        <p data-testid="row">Read</p>
      </div>
      <div ref={owner.setFooter} data-testid="footer">
        <p data-testid="strip-row">Task</p>
      </div>
    </div>
  );
}

let viewport: HTMLElement;
const following = () => owner.controller.isFollowing();
const bottomGap = () => layout.height - layout.client - layout.top;
/** One commit: rows leave and others land, the content ends `height` high and the position `up` px higher. */
async function rowsSwap({ remove, height, up }: { remove: boolean; height: number; up: number }) {
  await act(async () => {
    const content = viewport.querySelector('[data-testid="content"]')!;
    if (remove) content.querySelector('[data-testid="row"]')!.remove();
    content.append(document.createElement('span'));
    layout.height = height;
    layout.top -= up;
    await Promise.resolve();
  });
  fireEvent.scroll(viewport);
}

const originals: PropertyDescriptorMap = {};
beforeEach(() => {
  for (const name of Object.keys(DRIVEN))
    originals[name] = Object.getOwnPropertyDescriptor(Element.prototype, name) ?? {
      value: undefined,
      configurable: true,
    };
  Object.defineProperties(Element.prototype, DRIVEN);
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  Object.assign(layout, { height: 2000, client: 500, top: 0 });
  viewport = render(<Harness />).getByTestId('viewport');
});
afterEach(() => {
  Object.defineProperties(Element.prototype, originals);
  vi.unstubAllGlobals();
});

it('keeps following when rows are swapped and the content ends as high as it was', async () => {
  expect(layout.top).toBe(1500);
  await rowsSwap({ remove: true, height: 2000, up: 52 });
  expect(following()).toBe(true);
  expect(bottomGap()).toBe(0);
});

it('pins at once when rows leave and more content than they held lands', async () => {
  await rowsSwap({ remove: true, height: 2078, up: 27 });
  expect(following()).toBe(true);
  expect(bottomGap()).toBe(0);
});

it('still lets go on a move up when rows only landed and the content is as high as it was', async () => {
  await rowsSwap({ remove: false, height: 2000, up: 52 });
  expect(following()).toBe(false);
  expect(bottomGap()).toBe(52);
});

it('reads a move up with a pointer held as the reader dragging, though rows left', async () => {
  fireEvent.pointerDown(viewport);
  await rowsSwap({ remove: true, height: 2000, up: 52 });
  expect(following()).toBe(false);
});

/** One commit in the footer: a strip row leaves and another lands, both heights end as they were, the position `up`. */
async function stripSwap({ remove, up }: { remove: boolean; up: number }) {
  await act(async () => {
    const footer = viewport.querySelector('[data-testid="footer"]')!;
    if (remove) footer.querySelector('[data-testid="strip-row"]')!.remove();
    footer.append(document.createElement('span'));
    layout.top -= up;
    await Promise.resolve();
  });
  fireEvent.scroll(viewport);
}

it('keeps following when the strip under the transcript swaps a row and every height ends as it was', async () => {
  await stripSwap({ remove: true, up: 28 });
  expect(following()).toBe(true);
  expect(bottomGap()).toBe(0);
});

it('still lets go on a move up when the footer only gained a node', async () => {
  await stripSwap({ remove: false, up: 28 });
  expect(following()).toBe(false);
});

it('pins once when a removal coincides with the reader’s own scroll up, and lets go at their wheel input', async () => {
  // The reader's threaded scroll moved the position 40 px up; its wheel event has not arrived, and in the same task
  // rows left the content. Nothing tells the two apart yet, so the owner takes the move for the layout's.
  await rowsSwap({ remove: true, height: 2000, up: 40 });
  expect(following()).toBe(true);
  expect(bottomGap()).toBe(0);
  // The wheel input arrives: follow goes, and the next scroll up is the reader's to keep.
  fireEvent.wheel(viewport, { deltaY: -40 });
  expect(following()).toBe(false);
  layout.top -= 40;
  fireEvent.scroll(viewport);
  expect(following()).toBe(false);
  expect(bottomGap()).toBe(40);
});

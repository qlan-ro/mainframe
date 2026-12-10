/** `useRowAnchor` keeps a row where it is while it opens or folds, unless the browser or the tail does that. */
import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useRowAnchor } from '../../messages/turn/use-row-anchor';
import { TranscriptScrollProvider } from '../transcript-scroll-context';

let viewport: HTMLDivElement;
let row: HTMLDivElement;
let rowTop: number;
let anchors: boolean;
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('CSS', { supports: (property: string) => property === 'overflow-anchor' && anchors });
  viewport = document.createElement('div');
  row = viewport.appendChild(document.createElement('div'));
  row.getBoundingClientRect = () => ({ top: rowTop, bottom: rowTop + 40 }) as DOMRect;
  Object.defineProperties(viewport, { clientHeight: { value: 100 }, scrollHeight: { value: 1000 } });
  viewport.scrollTop = 300;
  rowTop = 50;
  anchors = true;
  document.body.append(viewport);
});
afterEach(() => {
  viewport.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Toggles the row (by the reader, or automatically) while 30 px land above it. */
function toggle(automatic: boolean, wrapper?: (props: { children: ReactNode }) => ReactNode) {
  const hook = renderHook(({ open }) => useRowAnchor(open), { initialProps: { open: false }, wrapper });
  hook.result.current.rowRef.current = row;
  act(() => hook.result.current.beforeToggle(automatic));
  rowTop += 30;
  hook.rerender({ open: true });
}

it.each([
  ['holds the row under the virtualized list', { owned: false, anchors: true }, 330],
  ['leaves the row to the browser under the plain list’s owner', { owned: true, anchors: true }, 300],
  ['holds the row under the owner where the browser cannot anchor', { owned: true, anchors: false }, 330],
  ['holds a row that folds by itself above a reader', { automatic: true }, 330],
  ['leaves a row that folds by itself to the tail while following', { automatic: true, following: true }, 300],
])('%s', (_, given: { owned?: boolean; anchors?: boolean; automatic?: boolean; following?: boolean }, top) => {
  anchors = given.anchors ?? true;
  const release = vi.fn();
  const controller = {
    owned: given.owned,
    viewportElement: { current: viewport },
    isFollowing: () => given.following === true,
    beginInteraction: vi.fn(() => release),
  };
  toggle(given.automatic === true, ({ children }) => (
    <TranscriptScrollProvider value={controller}>{children}</TranscriptScrollProvider>
  ));
  const locks = top === 300 ? 0 : 1;
  expect(viewport.scrollTop).toBe(top);
  expect(controller.beginInteraction).toHaveBeenCalledTimes(locks);
  act(() => vi.advanceTimersByTime(200));
  expect(release).toHaveBeenCalledTimes(locks);
});

it('holds the row inside the nearest scrolling area, until the reader scrolls it', () => {
  viewport.style.overflowY = 'auto';
  toggle(false);
  expect(viewport.scrollTop).toBe(330);
  viewport.scrollTop = 280;
  viewport.dispatchEvent(new Event('scroll'));
  act(() => vi.advanceTimersByTime(200));
  expect(viewport.scrollTop).toBe(280);
});

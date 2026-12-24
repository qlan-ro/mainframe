import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useTrimAtTail } from '../use-trim-at-tail';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** A reader's state: at the tail or above it, in the live window or in one around a jump target (`away`). */
type Place = 'tail' | 'above' | 'away at the tail' | 'away' | 'tail, turn running' | 'above, turn running';
it.each<[string, number, Place[]]>([
  ['comes back to the bottom', 1, ['tail', 'above', 'tail']],
  ['comes back twice', 2, ['above', 'tail', 'above', 'tail']],
  ['stays at the bottom', 0, ['tail', 'tail']],
  ['reaches the bottom of a window around a jump target', 0, ['away', 'away at the tail']],
  ['leaves that window while pinned', 1, ['away at the tail', 'tail']],
  ['stays at the bottom while turns end', 2, ['tail, turn running', 'tail', 'tail, turn running', 'tail']],
  ['is above the bottom when a turn ends', 0, ['above, turn running', 'above']],
  ['leaves that window above the bottom', 0, ['away', 'above']],
])('when the reader %s, trims %i times', (_, trims, places) => {
  let pinned = false;
  const listeners = new Set<() => void>();
  const owner = {
    controller: { viewportElement: { current: document.createElement('div') } },
    isPinned: () => pinned,
    subscribePinned: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const trim = vi.fn();
  const at = (place: Place) => {
    pinned = place.startsWith('tail') || place.endsWith('at the tail');
    return { away: place.startsWith('away'), turnOpen: place.endsWith('running') };
  };
  const view = renderHook(({ away, turnOpen }) => useTrimAtTail(owner, trim, away, turnOpen), {
    initialProps: at(places[0]!),
  });
  for (const place of places.slice(1)) {
    const props = at(place);
    act(() => listeners.forEach((listener) => listener()));
    view.rerender(props);
    act(() => void vi.runAllTimers());
  }
  expect(trim).toHaveBeenCalledTimes(trims);
});

it('cuts only above rows that fill the viewport, measured once the turn that ended has folded', () => {
  const viewport = document.createElement('div');
  /** Each turn's height, oldest first; the reader is at the bottom of a viewport 500 high. */
  const heights: Record<string, number> = { u1: 900, u2: 300, u3: 300, u4: 2000 };
  const tops = (id: string) => {
    const order = Object.keys(heights);
    return order.slice(0, order.indexOf(id)).reduce((sum, key) => sum + heights[key]!, 0);
  };
  const height = () => Object.values(heights).reduce((sum, each) => sum + each, 0);
  for (const id of Object.keys(heights)) {
    const row = document.createElement('div');
    row.dataset.messageId = id;
    row.getBoundingClientRect = () => new DOMRect(0, tops(id) - viewport.scrollTop, 0, heights[id]);
    viewport.append(row);
  }
  Object.defineProperties(viewport, {
    clientHeight: { value: 500 },
    scrollHeight: { get: height },
    scrollTop: { get: () => height() - 500 },
  });
  const owner = {
    controller: { viewportElement: { current: viewport } },
    isPinned: () => true,
    subscribePinned: () => () => undefined,
  };
  const trim = vi.fn<(mayStartAt: (id: string) => boolean) => void>();
  const view = renderHook(({ turnOpen }) => useTrimAtTail(owner, trim, false, turnOpen), {
    initialProps: { turnOpen: true },
  });

  view.rerender({ turnOpen: false });
  heights.u4 = 100;
  act(() => void vi.runAllTimers());

  const mayStartAt = trim.mock.calls[0]![0];
  expect(['u4', 'u3', 'u2', 'u1', 'not drawn'].filter(mayStartAt)).toEqual(['u2', 'u1']);
});

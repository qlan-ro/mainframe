import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useTrimAtTail } from '../use-trim-at-tail';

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
    isPinned: () => pinned,
    subscribePinned: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const trim = vi.fn();
  const at = (place: Place) => {
    pinned = place.startsWith('tail') || place.endsWith('at the tail');
    return { away: place.startsWith('away'), running: place.endsWith('running') };
  };
  const view = renderHook(({ away, running }) => useTrimAtTail(owner, trim, away, running), {
    initialProps: at(places[0]!),
  });
  for (const place of places.slice(1)) {
    const props = at(place);
    act(() => listeners.forEach((listener) => listener()));
    view.rerender(props);
  }
  expect(trim).toHaveBeenCalledTimes(trims);
});

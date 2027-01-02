import { useState } from 'react';
import type { GestureResponderEvent } from 'react-native';

/** A second tap this soon is the end of a double tap. */
export const DOUBLE_TAP_MS = 500;
/** How far, in points, the second tap of a double tap may land from the first. */
const DOUBLE_TAP_REACH = 24;

export type FirstTap = (action: () => void) => (event: GestureResponderEvent) => void;

function firstTaps(): FirstTap {
  let last: { at: number; x: number; y: number } | undefined;
  return (action) =>
    ({ nativeEvent: { pageX: x, pageY: y } }) => {
      const before = last;
      last = { at: Date.now(), x, y };
      const soon = before && last.at - before.at < DOUBLE_TAP_MS;
      // A screen reader's tap has no place, so it is never near another: it goes to what has the focus.
      if (soon && Math.hypot(x - before.x, y - before.y) <= DOUBLE_TAP_REACH) return;
      action();
    };
}

/**
 * Wraps the taps of a list, so that a double tap runs one action and not also that of the row that moved up under the
 * finger. Call it where the list is, since its rows come and go.
 */
export function useFirstTap(): FirstTap {
  return useState(firstTaps)[0];
}

/** True once what calls it has been on screen long enough not to take the second tap meant for what it replaced. */
export function useSettled() {
  const [shownAt] = useState(Date.now);
  return () => Date.now() - shownAt >= DOUBLE_TAP_MS;
}

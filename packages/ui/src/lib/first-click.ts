import type { MouseEvent } from 'react';

/** Runs `action` unless this is a later click of a double click, which may land on what moved under the pointer. */
export const onFirstClick = (action: () => void) => (event: MouseEvent) => {
  if (event.detail <= 1) action();
};

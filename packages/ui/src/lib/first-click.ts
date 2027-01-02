import type { MouseEvent } from 'react';

const isRepeat = (event: MouseEvent) => event.detail > 1;

/** Runs `action` unless this is a later click of a double click, which may land on what moved under the pointer. */
export const onFirstClick = (action: () => void) => (event: MouseEvent) => {
  if (!isRepeat(event)) action();
};

/** Spread on a button, or on a list whose rows move up when one goes: nothing inside gets a later click of a double click. */
export const firstClickOnly = {
  onClickCapture: (event: MouseEvent) => {
    if (!isRepeat(event)) return;
    event.preventDefault();
    event.stopPropagation();
  },
};

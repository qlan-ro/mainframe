import type React from 'react';

/** `none` and `box-only` keep touches from what is inside, as the native views do. */
export const touchGate = (pointerEvents: unknown) => ({
  'data-pointer-events': pointerEvents as string | undefined,
  onClickCapture: (event: React.MouseEvent) => {
    if (pointerEvents === 'none' || pointerEvents === 'box-only') event.stopPropagation();
  },
});

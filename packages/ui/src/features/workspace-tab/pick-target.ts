import type { MouseEvent } from 'react';

/** For content whose parts carry their own comment button: the row or paragraph that was pressed. */
export function pickMarkedTarget(event: MouseEvent<HTMLElement>): boolean {
  const part = (event.target as Element).closest('[data-comment-target]');
  const button = part?.querySelector<HTMLElement>('[data-comment-button]');
  // The press that is being handled keeps the button's own from arriving.
  if (button) queueMicrotask(() => button.click());
  return !!button;
}

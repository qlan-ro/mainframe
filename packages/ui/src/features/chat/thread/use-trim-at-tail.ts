import { useEffect, useRef, useSyncExternalStore, type RefObject } from 'react';

/** Whether the rows from `start` on fill the viewport, so a reader at the tail sees none of the rows above it. */
function fillsFrom(viewport: HTMLElement, start: string): boolean {
  const row = [...viewport.querySelectorAll<HTMLElement>('[data-message-id]')].find(
    ({ dataset }) => dataset.messageId === start,
  );
  if (!row) return false;
  const end = viewport.getBoundingClientRect().top - viewport.scrollTop + viewport.scrollHeight;
  return end - row.getBoundingClientRect().top >= viewport.clientHeight;
}

/**
 * Cuts the loaded window back to its newest page when the reader comes back to the tail: they
 * scrolled down to the bottom (pinned again), or left a window around a jump target while pinned
 * (the end of the window, a send, the scroll-to-bottom button). It is cut again each time a turn ends
 * under a pinned reader, who may stay at the bottom for days. They are at the bottom then, so rows
 * leaving above them need no anchoring, as long as those are off screen: the cut keeps enough turns to
 * fill the viewport, measured in the next task, once a turn that ended has folded. Not while in a window:
 * that one is a snapshot, and the live window was cut when it opened.
 */
export function useTrimAtTail(
  owner: {
    isPinned: () => boolean;
    subscribePinned: (listener: () => void) => () => void;
    controller: { viewportElement: RefObject<HTMLElement | null> };
  },
  trim: ((mayStartAt: (messageId: string) => boolean) => void) | undefined,
  away: boolean,
  turnOpen: boolean,
): void {
  const pinned = useSyncExternalStore(owner.subscribePinned, owner.isPinned, owner.isPinned);
  const { viewportElement } = owner.controller;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const was = useRef({ pinned, away, turnOpen });
  useEffect(() => {
    const before = was.current;
    was.current = { pinned, away, turnOpen };
    const pinnedAgain = pinned && !before.pinned;
    const leftWindow = before.away && !away && pinned;
    const turnEnded = before.turnOpen && !turnOpen && pinned;
    if (!(pinnedAgain || leftWindow || turnEnded) || away) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const viewport = viewportElement.current;
      if (viewport) trim?.((start) => fillsFrom(viewport, start));
    }, 0);
  }, [pinned, away, turnOpen, trim, viewportElement]);
}

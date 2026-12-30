import { useLayoutEffect, useRef, useState, type RefObject, type TouchEvent } from 'react';

/** A pull this far down puts the card away. */
const PULL_PX = 36;

/** Where a pull may start: the handle, or the card's head while nothing is scrolled above it. */
function startsPull(target: EventTarget, slot: HTMLElement) {
  if (!(target instanceof Element)) return false;
  return target.closest('[data-gate-handle]') || (slot.scrollTop <= 0 && target.closest('[data-gate-head]'));
}

/** The words that stay on the line, for a screen reader: the card behind it is out of its reach. */
function headText(slot: HTMLElement | null) {
  const head = slot?.querySelector('[data-gate-head]:not([hidden] *)');
  const words = head?.querySelectorAll(
    '[data-testid="gate-head-eyebrow"], [data-testid="gate-head-title"]:not(.gate-default-permission-title), h3',
  );
  return Array.from(words ?? [], (part) => part.textContent?.trim())
    .filter(Boolean)
    .join('. ');
}

/**
 * On a phone a request can be put away to one line, to read what it asks about. The card stays mounted, so what
 * was picked, typed and scrolled is there when it comes back.
 */
export function useGateFold(slotRef: RefObject<HTMLDivElement | null>) {
  const [folded, setFolded] = useState(false);
  const from = useRef<number | null>(null);
  const scrolled = useRef(0);
  const tapped = useRef(false);
  const [head, setHead] = useState('');

  useLayoutEffect(() => {
    if (!folded && slotRef.current) slotRef.current.scrollTop = scrolled.current;
    if (!tapped.current) return;
    tapped.current = false;
    // The button that was tapped is gone: its place goes to the one that undoes it.
    const next = slotRef.current?.querySelector<HTMLElement>(folded ? '[data-gate-line]' : '[data-gate-handle]');
    next?.focus({ preventScroll: true });
  }, [folded, slotRef]);

  const fold = () => {
    scrolled.current = slotRef.current?.scrollTop ?? 0;
    setHead(headText(slotRef.current));
    setFolded(true);
  };
  const follow = (distance: number) => {
    if (slotRef.current) slotRef.current.style.translate = distance > 0 ? `0 ${distance}px` : '';
  };
  const distance = (event: TouchEvent) => (event.changedTouches[0]?.clientY ?? 0) - (from.current ?? 0);
  const end = (event: TouchEvent, counts: boolean) => {
    if (from.current === null) return;
    const pulled = distance(event) >= PULL_PX;
    from.current = null;
    follow(0);
    if (counts && pulled) fold();
  };

  return {
    folded,
    head,
    fold: () => {
      tapped.current = true;
      fold();
    },
    unfold: () => {
      tapped.current = true;
      setFolded(false);
    },
    pull: {
      onTouchStart: (event: TouchEvent<HTMLDivElement>) => {
        const alone = event.touches.length === 1 && !folded && startsPull(event.target, event.currentTarget);
        from.current = alone ? (event.touches[0]?.clientY ?? null) : null;
      },
      onTouchMove: (event: TouchEvent) => {
        if (from.current !== null) follow(distance(event));
      },
      onTouchEnd: (event: TouchEvent) => end(event, true),
      onTouchCancel: (event: TouchEvent) => end(event, false),
    },
  };
}

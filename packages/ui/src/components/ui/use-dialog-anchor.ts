import { useLayoutEffect, useState } from 'react';

const MARK = 'data-confirm-anchor';

function position(card: HTMLElement, row: HTMLElement) {
  const { top, right, bottom, left } = row.getBoundingClientRect();
  const width = card.offsetWidth;
  const height = card.offsetHeight;
  const x = right + 8 + width <= innerWidth - 16 ? right + 8 : left - width - 8;
  if (bottom <= 0 || top >= innerHeight || x < 16 || x + width > innerWidth - 16) return;
  return { left: x, top: Math.max(16, Math.min(top, innerHeight - height - 16)), translate: 'none' };
}

/** Where an open question stands beside its row. A closed one, or one whose row is gone, keeps its last place. */
export function useDialogAnchor(anchor: HTMLElement | null | undefined, open: boolean) {
  const [card, ref] = useState<HTMLDivElement | null>(null);
  const [style, setStyle] = useState<ReturnType<typeof position>>();
  const [placed, setPlaced] = useState(anchor);
  if (open && placed !== anchor) {
    setPlaced(anchor);
    setStyle(undefined);
  }
  // Marked before the question takes the focus, which would otherwise close the menu the row is in.
  useLayoutEffect(() => {
    if (!open || !anchor) return;
    anchor.setAttribute(MARK, '');
    return () => anchor.removeAttribute(MARK);
  }, [anchor, open]);
  useLayoutEffect(() => {
    if (!open || !card || !anchor) return;
    const update = () => {
      if (anchor.isConnected) setStyle(position(card, anchor));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(card);
    observer.observe(anchor);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [anchor, card, open]);
  return { ref, style };
}

const MENUS = ['popover-content', 'dropdown-menu-content', 'dropdown-menu-sub-content', 'context-menu-content'];

/** Keeps a menu open while a question stands beside one of its rows: moving the focus there does not leave the menu. */
export function holdForQuestion<Leave extends Event>(own?: (event: Leave) => void) {
  return (event: Leave) => {
    own?.(event);
    const row = document.querySelector(`[${MARK}]`);
    if (row?.closest(MENUS.map((slot) => `[data-slot=${slot}]`).join())) event.preventDefault();
  };
}

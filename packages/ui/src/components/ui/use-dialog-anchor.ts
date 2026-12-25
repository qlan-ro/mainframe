import { useLayoutEffect, useState } from 'react';

function position(card: HTMLElement, row: HTMLElement) {
  const { top, right, bottom, left } = row.getBoundingClientRect();
  const width = card.offsetWidth;
  const height = card.offsetHeight;
  const x = right + 8 + width <= innerWidth - 16 ? right + 8 : left - width - 8;
  if (!row.isConnected || bottom <= 0 || top >= innerHeight || x < 16 || x + width > innerWidth - 16) return;
  return { left: x, top: Math.max(16, Math.min(top, innerHeight - height - 16)), translate: 'none' };
}

export function useDialogAnchor(anchor?: HTMLElement | null) {
  const [card, ref] = useState<HTMLDivElement | null>(null);
  const [style, setStyle] = useState<ReturnType<typeof position>>();
  useLayoutEffect(() => {
    if (!card || !anchor) return;
    const update = () => setStyle(position(card, anchor));
    update();
    anchor.setAttribute('data-confirm-anchor', '');
    const observer = new ResizeObserver(update);
    observer.observe(card);
    observer.observe(anchor);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
      anchor.removeAttribute('data-confirm-anchor');
    };
  }, [anchor, card]);
  return { ref, style: anchor ? style : undefined };
}

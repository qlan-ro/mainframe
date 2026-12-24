import { useCallback, useEffect } from 'react';

/** Marks the project names at the top edge of `viewport`, which must cover the rows under them. */
export function useParkedHeads(viewport: HTMLElement | null): () => void {
  const mark = useCallback(() => {
    if (!viewport) return;
    const top = viewport.getBoundingClientRect().top;
    for (const head of viewport.querySelectorAll('[data-project-head]')) {
      const { top: at, height } = head.getBoundingClientRect();
      head.toggleAttribute('data-parked', viewport.scrollTop > 0 && at < top + height);
    }
  }, [viewport]);
  useEffect(() => {
    viewport?.addEventListener('scroll', mark, { passive: true });
    return () => viewport?.removeEventListener('scroll', mark);
  }, [viewport, mark]);
  return mark;
}

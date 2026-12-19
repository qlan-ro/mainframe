import { useEffect } from 'react';

// WebKit can first measure a zero-height sidebar and never get another scroll event.
export function useNudgeViewport(scrollParent: HTMLDivElement | null) {
  useEffect(() => {
    if (scrollParent == null) return;
    const nudge = () => scrollParent.dispatchEvent(new Event('scroll'));
    let raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(nudge);
    });
    const timer = setTimeout(nudge, 300);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
    };
  }, [scrollParent]);
}

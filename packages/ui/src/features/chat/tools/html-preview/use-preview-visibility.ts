import { useEffect, useState, type RefObject } from 'react';

const MIN_VISIBLE_RATIO = 0.001;

export function usePreviewVisibility(slot: RefObject<HTMLDivElement | null>) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const node = slot.current;
    if (!node) return;
    let timer: ReturnType<typeof setTimeout>;
    const observer = new IntersectionObserver(
      (entries) => {
        clearTimeout(timer);
        const entry = entries[entries.length - 1];
        if (entry?.isIntersecting && entry.intersectionRatio >= MIN_VISIBLE_RATIO) {
          timer = setTimeout(() => setVisible(true), 120);
        } else {
          setVisible(false);
        }
      },
      { threshold: MIN_VISIBLE_RATIO },
    );
    observer.observe(node);
    return () => {
      observer.disconnect();
      clearTimeout(timer);
    };
  }, [slot]);
  return visible;
}

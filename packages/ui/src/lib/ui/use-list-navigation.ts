import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';

/** Keyboard nav for a single-column listbox driven from a text input. It starts at the top with each new `list`. */
export function useListNavigation(count: number, onConfirm: (index: number) => void, list: string) {
  const [picked, setActiveIndex] = useState(0);
  const inList = useCallback((index: number) => Math.max(0, Math.min(index, count - 1)), [count]);
  const activeIndex = inList(picked);
  useEffect(() => {
    setActiveIndex(0);
  }, [list]);
  const rowRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((i) => {
          const next = inList(inList(i) + 1);
          rowRefs.current[next]?.scrollIntoView({ block: 'nearest' });
          return next;
        });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((i) => {
          const next = inList(inList(i) - 1);
          rowRefs.current[next]?.scrollIntoView({ block: 'nearest' });
          return next;
        });
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (count > 0) onConfirm(activeIndex);
      }
    },
    [count, inList, activeIndex, onConfirm],
  );
  return { activeIndex, handleKeyDown, rowRefs };
}

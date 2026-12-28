import { useRef, useState, type KeyboardEvent } from 'react';

// cmdk highlights the first fuzzy result even when the typed name is invalid.
export function useBranchSelection(initial: string, ready = true) {
  const [selected, setSelected] = useState<string>();
  const navigated = useRef(false);
  return {
    value: selected ?? initial,
    onValueChange: (value: string) => {
      if (ready) setSelected(value);
    },
    onKeyDown: (event: KeyboardEvent) => {
      const key = event.key;
      if (
        ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key) ||
        (event.ctrlKey && ['n', 'j', 'p', 'k'].includes(key))
      )
        navigated.current = true;
      if (key === 'Enter' && !initial && !navigated.current) event.preventDefault();
    },
    reset: () => {
      navigated.current = false;
      setSelected(undefined);
    },
  };
}

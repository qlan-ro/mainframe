import { useRef, useCallback, createContext, useContext, useEffect, useState, type ReactNode } from 'react';

const HoverGroup = createContext<{ instant: boolean; change: (delta: number) => void } | null>(null);

export function HoverDelayGroup({ children, skip }: { children: ReactNode; skip: number }) {
  const count = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [instant, setInstant] = useState(false);
  const change = useCallback(
    (delta: number) => {
      count.current += delta;
      clearTimeout(timer.current);
      if (count.current > 0) setInstant(true);
      else timer.current = setTimeout(() => setInstant(false), skip);
    },
    [skip],
  );
  useEffect(() => () => clearTimeout(timer.current), []);
  return <HoverGroup.Provider value={{ instant, change }}>{children}</HoverGroup.Provider>;
}

interface OpenProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function useHoverDelay({ open, defaultOpen = false, onOpenChange }: OpenProps) {
  const group = useContext(HoverGroup);
  const [local, setLocal] = useState(defaultOpen);
  const visible = open ?? local;
  const change = group?.change;
  useEffect(() => {
    if (!visible || !change) return;
    change(1);
    return () => change(-1);
  }, [visible, change]);
  return {
    grouped: !!group,
    instant: group?.instant,
    onOpenChange: (next: boolean) => {
      if (open === undefined) setLocal(next);
      onOpenChange?.(next);
    },
  };
}

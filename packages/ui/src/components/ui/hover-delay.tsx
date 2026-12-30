import { useRef, useCallback, useMemo, createContext, useContext, useEffect, useState, type ReactNode } from 'react';

const CardInstant = createContext(false);
export const useInstantCard = () => useContext(CardInstant);

const HoverGroup = createContext<{ instant: () => boolean; change: (delta: number) => void } | null>(null);

export function HoverDelayGroup({ children, skip }: { children: ReactNode; skip: number }) {
  const count = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [instant, setInstant] = useState(false);
  const current = useRef(false);
  const mounted = useRef(true);
  const isInstant = useCallback(() => current.current, []);
  const update = useCallback((next: boolean) => {
    current.current = next;
    setInstant(next);
  }, []);
  const change = useCallback(
    (delta: number) => {
      count.current += delta;
      clearTimeout(timer.current);
      if (!mounted.current) return;
      if (count.current > 0) update(true);
      else timer.current = setTimeout(() => update(false), skip);
    },
    [skip, update],
  );
  useEffect(() => {
    mounted.current = true;
    return () => {
      // React cleans up the group before its open tooltips, which each report that they closed.
      mounted.current = false;
      clearTimeout(timer.current);
    };
  }, []);
  const group = useMemo(() => ({ instant: isInstant, change }), [isInstant, change]);
  return (
    <HoverGroup.Provider value={group}>
      <CardInstant.Provider value={instant}>{children}</CardInstant.Provider>
    </HoverGroup.Provider>
  );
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
    instant: group?.instant,
    onOpenChange: (next: boolean) => {
      if (open === undefined) setLocal(next);
      onOpenChange?.(next);
    },
  };
}

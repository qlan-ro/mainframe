import { useCallback, useState } from 'react';

export type PointMode = 'comment' | 'capture';

export interface Pointing {
  mode: PointMode | null;
  toggle: (mode: PointMode) => void;
  stop: () => void;
  /** Takes everything at once: Enter on the button that is on. */
  whole?: () => void;
}

/** Which of the two buttons is on. */
export function usePointing(): Pointing {
  const [mode, setMode] = useState<PointMode | null>(null);
  const toggle = useCallback((next: PointMode) => setMode((now) => (now === next ? null : next)), []);
  const stop = useCallback(() => setMode(null), []);
  return { mode, toggle, stop };
}

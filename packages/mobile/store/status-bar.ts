import { useEffect } from 'react';
import { create } from 'zustand';

export type BarStyle = 'light-content' | 'dark-content';

type Override = { style: BarStyle };

/** Screens drawn over the app with their own backdrop, newest last; the theme applies when none is up. */
export const useStatusBarOverrides = create<{ stack: readonly Override[] }>(() => ({ stack: [] }));

export function useStatusBarOverride(style: BarStyle | null): void {
  useEffect(() => {
    if (!style) return;
    const entry: Override = { style };
    useStatusBarOverrides.setState((s) => ({ stack: [...s.stack, entry] }));
    return () => useStatusBarOverrides.setState((s) => ({ stack: s.stack.filter((item) => item !== entry) }));
  }, [style]);
}

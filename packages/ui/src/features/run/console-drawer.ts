/** Which preview tabs have their console drawer open, so a launch row can open it from outside the tab. */
import { create } from 'zustand';

const drawerKey = (scopeKey: string, processName: string) => `${scopeKey}\0${processName}`;

const useConsoleDrawers = create<{ open: Readonly<Record<string, boolean>> }>(() => ({ open: {} }));

export function setConsoleDrawerOpen(scopeKey: string, processName: string, open: boolean): void {
  useConsoleDrawers.setState((s) => ({ open: { ...s.open, [drawerKey(scopeKey, processName)]: open } }));
}

export function useConsoleDrawerOpen(scopeKey: string, processName: string): boolean {
  return useConsoleDrawers((s) => s.open[drawerKey(scopeKey, processName)] ?? false);
}

export function resetConsoleDrawers(): void {
  useConsoleDrawers.setState({ open: {} });
}

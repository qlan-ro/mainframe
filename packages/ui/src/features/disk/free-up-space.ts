import { create } from 'zustand';

interface FreeUpSpace {
  /** The worker whose worktrees the window lists, while it is open. */
  port: number | null;
  /** Grows with every window that deleted something, so the sizes elsewhere are read again. */
  freed: number;
}

export const useFreeUpSpace = create<FreeUpSpace>(() => ({ port: null, freed: 0 }));

export const openFreeUpSpace = (port: number) => useFreeUpSpace.setState({ port });

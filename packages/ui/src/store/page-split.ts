/** The Overview and the chat of Home or a project, side by side: the chat's width, and the Overview that slides over it where both don't fit. */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { guardedScopedStorage } from '@/lib/guarded-storage';

/** What each half keeps, or only the chat stays. */
export const MIN_HALF = 400;

interface PageSplitState {
  /** The only part that outlives a restart. */
  chatWidth: number;
  /** Measured by the page. */
  fits: boolean;
  /** The Overview stands over the chat for a moment. */
  open: boolean;
  setChatWidth: (chatWidth: number) => void;
  measure: (fits: boolean) => void;
  toggle: () => void;
  close: () => void;
}

export const usePageSplit = create<PageSplitState>()(
  persist(
    (set, get) => ({
      chatWidth: 548,
      fits: true,
      open: false,
      setChatWidth: (chatWidth) => set({ chatWidth }),
      measure: (fits) => {
        if (get().fits !== fits) set({ fits, open: false });
      },
      toggle: () => set((s) => ({ open: !s.open && !s.fits })),
      close: () => {
        if (get().open) set({ open: false });
      },
    }),
    {
      name: 'mf:page-split',
      version: 1,
      storage: guardedScopedStorage(),
      partialize: ({ chatWidth }) => ({ chatWidth }),
    },
  ),
);

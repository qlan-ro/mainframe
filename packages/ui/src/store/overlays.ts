/**
 * Open-state for the global overlay surfaces (search palette, review modal).
 * Mirrors store/files.ts: a flag per overlay, mutated by the intent subscriber and the overlay's own close handler. The directory picker
 * is NOT here — it is a promise-bridge (features/files/use-directory-picker.ts).
 */
import { create } from 'zustand';

interface OverlaysStore {
  paletteOpen: boolean;
  paletteScope?: 'archived';
  reviewOpen: boolean;
  setPaletteOpen: (open: boolean, scope?: 'archived') => void;
  setReviewOpen: (open: boolean) => void;
}

export const useOverlaysStore = create<OverlaysStore>()((set) => ({
  paletteOpen: false,
  reviewOpen: false,
  setPaletteOpen: (open, paletteScope) => set({ paletteOpen: open, paletteScope }),
  setReviewOpen: (open) => set({ reviewOpen: open }),
}));

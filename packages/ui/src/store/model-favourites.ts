/**
 * The model picker's favourites: adapter and model pairs (`rowKey`), in the order they were
 * starred. Kept on this device under `mf:model-favourites`, like the other UI preferences.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { guardedStorage } from '@/lib/guarded-storage';

interface ModelFavouritesState {
  keys: string[];
  toggle: (key: string) => void;
}

export const useModelFavourites = create<ModelFavouritesState>()(
  persist(
    (set) => ({
      keys: [],
      toggle: (key) =>
        set((s) => ({ keys: s.keys.includes(key) ? s.keys.filter((k) => k !== key) : [...s.keys, key] })),
    }),
    { name: 'mf:model-favourites', storage: guardedStorage() },
  ),
);

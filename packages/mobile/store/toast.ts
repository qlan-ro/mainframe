import { create } from 'zustand';

interface ToastState {
  message: string | null;
  /** Bumped on every show so a repeat of the same message restarts the dismiss timer. */
  nonce: number;
  undo?: () => void;
  show: (message: string, undo?: () => void) => void;
  hide: () => void;
}

export const useToastStore = create<ToastState>((set) => ({
  message: null,
  nonce: 0,
  show: (message, undo) => set((s) => ({ message, undo, nonce: s.nonce + 1 })),
  hide: () => set({ message: null, undo: undefined }),
}));

export function showToast(message: string, undo?: () => void): void {
  useToastStore.getState().show(message, undo);
}

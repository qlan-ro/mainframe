import { create } from 'zustand';

interface Toast {
  message: string;
  undo?: () => void;
}

interface ToastState {
  message: string | null;
  nonce: number;
  undo?: () => void;
  queue: Toast[];
  show: (message: string, undo?: () => void) => void;
  hide: () => void;
}

export const useToastStore = create<ToastState>((set) => ({
  message: null,
  nonce: 0,
  queue: [],
  show: (message, undo) =>
    set((s) => {
      if (!s.undo) return { message, undo, nonce: s.nonce + 1 };
      return { queue: [...s.queue.filter((item) => item.undo), { message, undo }] };
    }),
  hide: () =>
    set((s) => {
      const [next, ...queue] = s.queue;
      return { message: next?.message ?? null, undo: next?.undo, queue, nonce: s.nonce + 1 };
    }),
}));

export function showToast(message: string, undo?: () => void): void {
  useToastStore.getState().show(message, undo);
}

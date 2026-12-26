import { create } from 'zustand';

interface Toast {
  message: string;
  undo?: () => void;
  /** Runs once the time for Undo has passed. */
  expired?: () => void;
}

interface ToastState {
  message: string | null;
  nonce: number;
  undo?: () => void;
  expired?: () => void;
  queue: Toast[];
  show: (message: string, undo?: () => void, expired?: () => void) => void;
  hide: () => void;
}

export const useToastStore = create<ToastState>((set) => ({
  message: null,
  nonce: 0,
  queue: [],
  show: (message, undo, expired) =>
    set((s) => {
      if (!s.undo) return { message, undo, expired, nonce: s.nonce + 1 };
      return { queue: [...s.queue.filter((item) => item.undo), { message, undo, expired }] };
    }),
  hide: () =>
    set((s) => {
      const [next, ...queue] = s.queue;
      return { message: next?.message ?? null, undo: next?.undo, expired: next?.expired, queue, nonce: s.nonce + 1 };
    }),
}));

export function showToast(message: string, undo?: () => void, expired?: () => void): void {
  useToastStore.getState().show(message, undo, expired);
}

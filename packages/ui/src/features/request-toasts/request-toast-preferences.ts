import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { GateKind } from './request-model';

interface RequestToastPreferences {
  enabled: Partial<Record<GateKind, boolean>>;
  setEnabled: (kind: GateKind, on: boolean) => void;
}

export const useRequestToastPreferences = create<RequestToastPreferences>()(
  persist(
    (set) => ({
      enabled: {},
      setEnabled: (kind, on) => set((state) => ({ enabled: { ...state.enabled, [kind]: on } })),
    }),
    { name: 'mf:request-toasts', partialize: ({ enabled }) => ({ enabled }) },
  ),
);

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { guardedStorage } from '@/lib/guarded-storage';
import type { GateKind } from './request-model';

interface RequestToastPreferences {
  enabled: Partial<Record<GateKind, boolean>>;
  worktreeOffers: boolean;
  delegatedChatResults: boolean;
  setWorktreeOffers: (on: boolean) => void;
  setDelegatedChatResults: (on: boolean) => void;
  setEnabled: (kind: GateKind, on: boolean) => void;
}

export const useRequestToastPreferences = create<RequestToastPreferences>()(
  persist(
    (set) => ({
      enabled: {},
      worktreeOffers: true,
      delegatedChatResults: true,
      setWorktreeOffers: (worktreeOffers) => set({ worktreeOffers }),
      setDelegatedChatResults: (delegatedChatResults) => set({ delegatedChatResults }),
      setEnabled: (kind, on) => set((state) => ({ enabled: { ...state.enabled, [kind]: on } })),
    }),
    {
      name: 'mf:request-toasts',
      storage: guardedStorage(),
      partialize: ({ enabled, worktreeOffers, delegatedChatResults }) => ({
        enabled,
        worktreeOffers,
        delegatedChatResults,
      }),
    },
  ),
);

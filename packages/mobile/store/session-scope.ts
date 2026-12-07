import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

interface SessionScope {
  scopes: Record<string, string[]>;
  setScope: (serverId: string, ids: string[]) => void;
}

export const EMPTY_PROJECT_SCOPE: readonly string[] = [];

export const useSessionScope = create<SessionScope>()(
  persist(
    (set) => ({
      scopes: {},
      setScope: (serverId, ids) => set((state) => ({ scopes: { ...state.scopes, [serverId]: ids } })),
    }),
    { name: 'session-project-scope', storage: createJSONStorage(() => AsyncStorage) },
  ),
);

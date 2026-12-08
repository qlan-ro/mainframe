import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { clearToken } from '../lib/token-store';

export type ServerStatus = 'connected' | 'connecting' | 'unreachable' | 'needs-repair';

export interface Server {
  id: string;
  label: string;
  host: string;
  pairedAt: number;
}

interface ServersState {
  servers: Server[];
  activeId: string | null;
  /** Live connection status, never persisted — reset to unknown on cold start. */
  status: Record<string, ServerStatus>;
  addServer: (input: { label: string; host: string; id?: string }) => string;
  renameServer: (id: string, label: string) => void;
  removeServer: (id: string) => void;
  setActive: (id: string | null) => void;
  setStatus: (id: string, status: ServerStatus) => void;
}

interface PersistedServers {
  servers: Server[];
  activeId: string | null;
}

/** Ids seeded by `gallery/fixtures.ts`'s `MV_DAEMONS_SEED` (excluding `studio`, which
 * can coincide with a real server's id/label — never purge by label). */
const FIXTURE_SERVER_IDS = new Set(['beast', 'hel1', 'oldbox']);

/** Defensive boot purge: drops any server whose id is a known gallery fixture, run
 * on every rehydration so a fixture seed that slipped into storage self-heals. */
export function purgeFixtureServers(state: PersistedServers): PersistedServers | null {
  if (!state.servers.some((s) => FIXTURE_SERVER_IDS.has(s.id))) return null;
  const servers = state.servers.filter((s) => !FIXTURE_SERVER_IDS.has(s.id));
  const activeId = state.activeId && FIXTURE_SERVER_IDS.has(state.activeId) ? null : state.activeId;
  return { servers, activeId };
}

/** While set, `partialize` persists this captured snapshot instead of live state —
 * used by `gallery/fixtures.ts` to seed the store for demo pages without ever
 * writing fixture data to disk, even if the app is killed before it can restore. */
let seedGuardSnapshot: PersistedServers | null = null;

export function setServersSeedGuard(snapshot: PersistedServers | null): void {
  seedGuardSnapshot = snapshot;
}

export const useServersStore = create<ServersState>()(
  persist(
    (set) => ({
      servers: [],
      activeId: null,
      status: {},

      addServer: ({ label, host, id }) => {
        const newId = id ?? Crypto.randomUUID();
        const server: Server = { id: newId, label, host, pairedAt: Date.now() };
        set((s) => ({ servers: [...s.servers, server] }));
        return newId;
      },

      renameServer: (id, label) =>
        set((s) => ({
          servers: s.servers.map((srv) => (srv.id === id ? { ...srv, label } : srv)),
        })),

      removeServer: (id) => {
        clearToken(id).catch(() => {
          /* expected: token wipe is best-effort; a missing key is not an error */
        });
        set((s) => {
          const status = { ...s.status };
          delete status[id];
          return {
            servers: s.servers.filter((srv) => srv.id !== id),
            activeId: s.activeId === id ? null : s.activeId,
            status,
          };
        });
      },

      setActive: (activeId) => set({ activeId }),

      setStatus: (id, status) => set((s) => ({ status: { ...s.status, [id]: status } })),
    }),
    {
      name: 'mainframe-servers',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (s) => seedGuardSnapshot ?? { servers: s.servers, activeId: s.activeId },
      onRehydrateStorage: () => (state) => {
        if (!state) return;
        const purged = purgeFixtureServers(state);
        if (purged) useServersStore.setState(purged);
      },
    },
  ),
);

let activeServerEpoch = 0;
useServersStore.subscribe((state, previous) => {
  if (state.activeId !== previous.activeId) activeServerEpoch += 1;
});

export function getActiveServerEpoch(): number {
  return activeServerEpoch;
}

export function activeServer(): Server | null {
  const { servers, activeId } = useServersStore.getState();
  return servers.find((s) => s.id === activeId) ?? null;
}

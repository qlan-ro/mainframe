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
  /** The id this worker names itself by, in a push or a move link. Learned from it. */
  workerId?: string;
}

interface ServersState {
  servers: Server[];
  activeId: string | null;
  /** Workers the person disconnected from this phone. They stay paired. */
  disconnected: string[];
  /** Live connection status, never persisted — reset to unknown on cold start. */
  status: Record<string, ServerStatus>;
  /** When each worker last answered. */
  answeredAt: Record<string, number>;
  /** Since when a worker has been asked without an answer, never persisted. */
  lostAt: Record<string, number>;
  addServer: (input: { label: string; host: string; id?: string }) => string;
  renameServer: (id: string, label: string) => void;
  setWorkerId: (id: string, workerId: string) => void;
  removeServer: (id: string) => void;
  setActive: (id: string | null) => void;
  setStatus: (id: string, status: ServerStatus) => void;
  /** Counts the wait for a lost worker from now: it is asked again after a pause. */
  restartLoss: (id: string) => void;
  setDisconnected: (id: string, disconnected: boolean) => void;
}

interface PersistedServers {
  servers: Server[];
  activeId: string | null;
  disconnected?: string[];
  answeredAt?: Record<string, number>;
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

function without<T>(record: Record<string, T>, id: string): Record<string, T> {
  const { [id]: _, ...rest } = record;
  return rest;
}

export const useServersStore = create<ServersState>()(
  persist(
    (set) => ({
      servers: [],
      activeId: null,
      disconnected: [],
      status: {},
      answeredAt: {},
      lostAt: {},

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

      setWorkerId: (id, workerId) =>
        set((s) => ({ servers: s.servers.map((srv) => (srv.id === id ? { ...srv, workerId } : srv)) })),

      removeServer: (id) => {
        clearToken(id).catch(() => {
          /* expected: token wipe is best-effort; a missing key is not an error */
        });
        set((s) => {
          return {
            servers: s.servers.filter((srv) => srv.id !== id),
            activeId: s.activeId === id ? null : s.activeId,
            disconnected: s.disconnected.filter((item) => item !== id),
            status: without(s.status, id),
            answeredAt: without(s.answeredAt, id),
            lostAt: without(s.lostAt, id),
          };
        });
      },

      // A worker picked again gets its ten seconds again.
      setActive: (activeId) => set((s) => ({ activeId, lostAt: activeId ? without(s.lostAt, activeId) : s.lostAt })),

      setStatus: (id, status) =>
        set((s) => {
          const now = Date.now();
          const answers = status === 'connected';
          return {
            status: { ...s.status, [id]: status },
            answeredAt: answers || s.status[id] === 'connected' ? { ...s.answeredAt, [id]: now } : s.answeredAt,
            lostAt: answers ? without(s.lostAt, id) : { ...s.lostAt, [id]: s.lostAt[id] ?? now },
          };
        }),

      restartLoss: (id) => set((s) => (id in s.lostAt ? { lostAt: { ...s.lostAt, [id]: Date.now() } } : s)),

      setDisconnected: (id, disconnected) =>
        set((s) => {
          const others = s.disconnected.filter((item) => item !== id);
          return { disconnected: disconnected ? [...others, id] : others, lostAt: without(s.lostAt, id) };
        }),
    }),
    {
      name: 'mainframe-servers',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (s) =>
        seedGuardSnapshot ?? {
          servers: s.servers,
          activeId: s.activeId,
          disconnected: s.disconnected,
          answeredAt: s.answeredAt,
        },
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

export function isDisconnected(id: string | null): boolean {
  return id !== null && useServersStore.getState().disconnected.includes(id);
}

export function activeServer(): Server | null {
  const { servers, activeId } = useServersStore.getState();
  return servers.find((s) => s.id === activeId) ?? null;
}

import AsyncStorage from '@react-native-async-storage/async-storage';
import { useMemo } from 'react';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { activeServer, useServersStore, type Server } from './servers';

type History = Record<string, Record<string, string>>;
const useHistory = create<History>()(
  persist(() => ({}), {
    name: 'seen-session-failures',
    storage: createJSONStorage(() => AsyncStorage),
  }),
);

function keys(server: Server) {
  const local = 'server:' + server.id;
  return server.workerId ? [local, 'worker:' + server.workerId] : [local];
}

export function rememberFailure(id: string, failedAt: string) {
  const server = activeServer();
  if (!server) return;
  const history = useHistory.getState();
  const updates: History = {};
  for (const key of keys(server)) {
    if (history[key]?.[id] !== failedAt) updates[key] = { ...history[key], [id]: failedAt };
  }
  if (Object.keys(updates).length) useHistory.setState(updates);
}

export function seenFailures(server: Server | null, history = useHistory.getState()) {
  return new Map(server ? keys(server).flatMap((key) => Object.entries(history[key] ?? {})) : []);
}

export function useSeenFailures() {
  const server = useServersStore((s) => s.servers.find((x) => x.id === s.activeId) ?? null);
  const history = useHistory();
  return useMemo(() => seenFailures(server, history), [server, history]);
}

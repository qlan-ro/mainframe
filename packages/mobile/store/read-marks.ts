import AsyncStorage from '@react-native-async-storage/async-storage';
import { useMemo } from 'react';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { activeServer, useServersStore, type Server } from './servers';

type History = Record<string, Record<string, string>>;

/**
 * Up to when this phone has read a chat, until its worker knows it too. The name is
 * from before the worker kept it: the phone hands over the failures it had seen.
 */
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

export function rememberRead(id: string, unreadAt: string) {
  const server = activeServer();
  if (!server) return;
  const history = useHistory.getState();
  const updates = keys(server).map((key) => [key, { ...history[key], [id]: unreadAt }]);
  useHistory.setState(Object.fromEntries(updates));
}

export function readMarks(server: Server | null, history = useHistory.getState()): ReadonlyMap<string, string> {
  return new Map(server ? keys(server).flatMap((key) => Object.entries(history[key] ?? {})) : []);
}

/** Whether the worker calls the chat unread and this phone has not read it since. */
export const isNew = (marks: ReadonlyMap<string, string>, id: string, unreadAt: string | undefined): boolean =>
  !!unreadAt && !((marks.get(id) ?? '') >= unreadAt);

export function useReadMarks() {
  const server = useServersStore((s) => s.servers.find((x) => x.id === s.activeId) ?? null);
  const history = useHistory();
  return useMemo(() => readMarks(server, history), [server, history]);
}

export const onReadMarksLoaded = (listener: () => void): (() => void) => useHistory.persist.onFinishHydration(listener);

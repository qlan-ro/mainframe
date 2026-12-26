import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { guardedStorage } from '@/lib/guarded-storage';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';

type Links = Record<string, string[]>;
const links = create<{ sessions: Links }>()(
  persist(() => ({ sessions: {} }), { name: 'mf-task-sessions', storage: guardedStorage() }),
);

export const taskKey = (id: string) => JSON.stringify([getActiveDaemon().id, id]);

export function rememberSession(key: string, chat: string) {
  links.setState(({ sessions }) => ({
    sessions: { ...sessions, [key]: [chat, ...(sessions[key] ?? []).filter((id) => id !== chat)] },
  }));
}

export function useTaskSessions(id: string) {
  const key = taskKey(id);
  return links((state) => state.sessions[key]);
}

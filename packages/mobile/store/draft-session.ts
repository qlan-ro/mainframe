import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Chat } from '@qlan-ro/mainframe-types';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { composerDraftKey, useComposerDrafts } from './composer-drafts';
import { without } from './send-copies';
import { useServersStore } from './servers';

/**
 * Route id for an unsaved session. Tapping "+" opens the chat screen with this
 * id and NO daemon chat — the real `POST /api/chats` is deferred to the first
 * send, so a session the user never messages is never persisted (mirrors desktop).
 */
export const DRAFT_CHAT_ID = 'new';

/** Config chosen in the composer before the session exists, seeded onto the real chat at creation. */
export type DraftConfig = Partial<Chat>;

/** The session a first message was for. */
export interface FirstSession {
  serverId: string;
  projectId: string;
  adapterId: string;
  chatId: string;
}

interface DraftSessionState {
  projectId: string | null;
  config: DraftConfig;
  /** Where the open draft's text and settings are kept. */
  draftKey: string | null;
  /** The settings of each draft in which something was chosen, by draft key. */
  chosen: Record<string, DraftConfig>;
  /** Sessions whose first message is not known to be in, by draft key: sending it again must not start another. */
  sessions: Record<string, FirstSession>;
  init: (projectId: string, adapterId: string) => void;
  update: (patch: DraftConfig) => void;
  /** Moves the open draft to the worker's changed default provider, unless something was chosen in it. */
  followDefault: (adapterId: string) => void;
  keepSession: (draftKey: string, session: FirstSession) => void;
  /** The session has its first message: the next one from this draft starts another. */
  forget: (draftKey: string) => void;
  clear: () => void;
}

type Persisted = Pick<DraftSessionState, 'chosen' | 'sessions'>;

const newSessionKey = (projectId: string) =>
  composerDraftKey(useServersStore.getState().activeId, DRAFT_CHAT_ID, projectId);

const hasDraft = (draftKey: string) => useComposerDrafts.getState().drafts[draftKey] !== undefined;

export const useDraftSessionStore = create<DraftSessionState>()(
  persist(
    (set) => ({
      projectId: null,
      config: {},
      draftKey: null,
      chosen: {},
      sessions: {},
      init: (projectId, adapterId) =>
        set(({ chosen, sessions }) => {
          const draftKey = newSessionKey(projectId);
          const session = sessions[draftKey];
          const kept = session || hasDraft(draftKey) ? chosen[draftKey] : undefined;
          if (kept) return { projectId, draftKey, config: kept };
          const config = { adapterId: session?.adapterId ?? adapterId };
          return { projectId, draftKey, config, chosen: without(chosen, draftKey) };
        }),
      update: (patch) =>
        set(({ config, draftKey, chosen }) => {
          const next = { ...config, ...patch };
          return draftKey ? { config: next, chosen: { ...chosen, [draftKey]: next } } : { config: next };
        }),
      followDefault: (adapterId) =>
        set((state) => {
          const { projectId, draftKey, config, sessions } = state;
          if (!projectId || draftKey !== newSessionKey(projectId) || sessions[draftKey]) return state;
          const untouched = Object.keys(config).every((key) => key === 'adapterId');
          return untouched && config.adapterId !== adapterId ? { config: { adapterId } } : state;
        }),
      keepSession: (draftKey, session) => set(({ sessions }) => ({ sessions: { ...sessions, [draftKey]: session } })),
      forget: (draftKey) =>
        set(({ chosen, sessions }) => ({
          chosen: without(chosen, draftKey),
          sessions: without(sessions, draftKey),
        })),
      clear: () => set({ projectId: null, draftKey: null, config: {} }),
    }),
    {
      name: 'draft-session',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ chosen, sessions }): Persisted => ({ chosen, sessions }),
      merge: (persisted, current) => ({
        ...current,
        chosen: { ...(persisted as Persisted | undefined)?.chosen, ...current.chosen },
        sessions: { ...(persisted as Persisted | undefined)?.sessions, ...current.sessions },
      }),
    },
  ),
);

useServersStore.subscribe(({ servers }, previous) => {
  const removed = previous.servers.filter(({ id }) => !servers.some((server) => server.id === id));
  if (!removed.length) return;
  const stays = (key: string) => !removed.some(({ id }) => id === (JSON.parse(key) as string[])[0]);
  const staying = <T>(record: Record<string, T>) =>
    Object.fromEntries(Object.entries(record).filter(([key]) => stays(key)));
  useDraftSessionStore.setState(({ chosen, sessions }) => ({ chosen: staying(chosen), sessions: staying(sessions) }));
});

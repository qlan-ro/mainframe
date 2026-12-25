import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Chat } from '@qlan-ro/mainframe-types';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { hasFirstSession } from '../lib/first-session-attempts';
import { composerDraftKey, useComposerDrafts } from './composer-drafts';
import { useServersStore } from './servers';

/**
 * Route id for an unsaved session. Tapping "+" opens the chat screen with this
 * id and NO daemon chat — the real `POST /api/chats` is deferred to the first
 * send, so a session the user never messages is never persisted (mirrors desktop).
 */
export const DRAFT_CHAT_ID = 'new';

/** Config chosen in the composer before the session exists, seeded onto the real chat at creation. */
export type DraftConfig = Partial<Chat>;

interface DraftSessionState {
  projectId: string | null;
  config: DraftConfig;
  /** Where the open draft's text and settings are kept. */
  draftKey: string | null;
  /** The settings of each draft in which something was chosen, by draft key. */
  chosen: Record<string, DraftConfig>;
  init: (projectId: string, adapterId: string) => void;
  update: (patch: DraftConfig) => void;
  /** Moves the open draft to the worker's changed default provider, unless something was chosen in it. */
  followDefault: (adapterId: string) => void;
  forgetChosen: (draftKey: string) => void;
  clear: () => void;
}

type Persisted = Pick<DraftSessionState, 'chosen'>;

const newSessionKey = (projectId: string) =>
  composerDraftKey(useServersStore.getState().activeId, DRAFT_CHAT_ID, projectId);

const isUnsent = (draftKey: string) =>
  useComposerDrafts.getState().drafts[draftKey] !== undefined || hasFirstSession(draftKey);

const without = (chosen: Persisted['chosen'], draftKey: string) =>
  Object.fromEntries(Object.entries(chosen).filter(([key]) => key !== draftKey));

export const useDraftSessionStore = create<DraftSessionState>()(
  persist(
    (set) => ({
      projectId: null,
      config: {},
      draftKey: null,
      chosen: {},
      init: (projectId, adapterId) =>
        set(({ chosen }) => {
          const draftKey = newSessionKey(projectId);
          const kept = isUnsent(draftKey) ? chosen[draftKey] : undefined;
          if (kept) return { projectId, draftKey, config: kept };
          return { projectId, draftKey, config: { adapterId }, chosen: without(chosen, draftKey) };
        }),
      update: (patch) =>
        set(({ config, draftKey, chosen }) => {
          const next = { ...config, ...patch };
          return draftKey ? { config: next, chosen: { ...chosen, [draftKey]: next } } : { config: next };
        }),
      followDefault: (adapterId) =>
        set((state) => {
          const { projectId, draftKey, config } = state;
          if (!projectId || draftKey !== newSessionKey(projectId)) return state;
          const untouched = Object.keys(config).every((key) => key === 'adapterId');
          return untouched && config.adapterId !== adapterId ? { config: { adapterId } } : state;
        }),
      forgetChosen: (draftKey) => set(({ chosen }) => ({ chosen: without(chosen, draftKey) })),
      clear: () => set({ projectId: null, draftKey: null, config: {} }),
    }),
    {
      name: 'draft-session',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ chosen }): Persisted => ({ chosen }),
      merge: (persisted, current) => ({
        ...current,
        chosen: { ...(persisted as Persisted | undefined)?.chosen, ...current.chosen },
      }),
    },
  ),
);

useServersStore.subscribe(({ servers }, previous) => {
  const removed = previous.servers.filter(({ id }) => !servers.some((server) => server.id === id));
  if (!removed.length) return;
  const stays = (key: string) => !removed.some(({ id }) => id === (JSON.parse(key) as string[])[0]);
  useDraftSessionStore.setState(({ chosen }) => ({
    chosen: Object.fromEntries(Object.entries(chosen).filter(([key]) => stays(key))),
  }));
});

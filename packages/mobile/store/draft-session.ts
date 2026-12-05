import { create } from 'zustand';
import type { Chat } from '@qlan-ro/mainframe-types';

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
  init: (projectId: string, adapterId: string) => void;
  update: (patch: DraftConfig) => void;
  clear: () => void;
}

export const useDraftSessionStore = create<DraftSessionState>((set) => ({
  projectId: null,
  config: {},
  init: (projectId, adapterId) => set({ projectId, config: { adapterId } }),
  update: (patch) => set((s) => ({ config: { ...s.config, ...patch } })),
  clear: () => set({ projectId: null, config: {} }),
}));
